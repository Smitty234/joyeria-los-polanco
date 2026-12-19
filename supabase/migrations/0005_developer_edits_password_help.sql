-- =============================================================================
-- Joyería Los Polanco: developer role, sale edit requests, password help
-- Applied by .github/workflows/supabase.yml.
--
-- 1. A third role, `developer` (one person at most). The developer can do
--    everything the owner can, and is the only one who creates owners.
--    Owners create employees. is_owner() now means "owner or developer".
-- 2. Staff can ask to correct a sale. The request waits until an owner or the
--    developer approves it; approving updates the sale and moves the stock.
--    When an owner or the developer edits a sale, it applies at once.
-- 3. The login page can ask for password help without logging in. The owner
--    (for employees) or the developer (for owners) sees it in "Avisos".
-- =============================================================================

begin;

-- -----------------------------------------------------------------------------
-- 1. Developer role
-- -----------------------------------------------------------------------------

alter table public.profiles drop constraint profiles_role_check;
alter table public.profiles
  add constraint profiles_role_check check (role in ('developer', 'owner', 'employee'));

-- Only one developer.
create unique index profiles_one_developer on public.profiles ((true)) where role = 'developer';

-- Accounts change only through the create-user Edge Function (service key), so
-- nobody can promote themselves with a direct API call.
revoke update on public.profiles from authenticated;
drop policy profiles_update_owner on public.profiles;

grant update (full_name) on public.profiles to service_role;

create or replace function public.is_owner()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.profiles
     where id = auth.uid() and active and role in ('owner', 'developer')
  );
$$;

create function public.is_developer()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (select 1 from public.profiles where id = auth.uid() and active and role = 'developer');
$$;

-- Whether the caller may manage this account: the developer manages owners and
-- employees; an owner manages employees.
create function public.can_manage_user(p_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
      from public.profiles me
      join public.profiles target on target.id = p_user_id
     where me.id = auth.uid()
       and me.active
       and (   (me.role = 'developer' and target.role <> 'developer')
            or (me.role = 'owner' and target.role = 'employee'))
  );
$$;

-- -----------------------------------------------------------------------------
-- 2. Sale edit requests
-- -----------------------------------------------------------------------------

alter table public.sales
  add column edited_at timestamptz,
  add column edited_by uuid references public.profiles (id);

alter table public.inventory_movements drop constraint inventory_movements_reason_check;
alter table public.inventory_movements
  add constraint inventory_movements_reason_check
  check (reason in ('sale', 'restock', 'adjustment', 'void', 'edit'));

create table public.sale_edit_requests (
  id                bigint generated always as identity primary key,
  created_at        timestamptz not null default now(),
  sale_id           bigint not null references public.sales (id),
  requested_by      uuid   not null references public.profiles (id),
  reason            text,
  status            text   not null default 'pending'
                      check (status in ('pending', 'approved', 'rejected', 'cancelled')),
  -- The corrected sale (same rules as record_sale).
  category_id       bigint not null references public.categories (id),
  material          text   not null check (material in ('gold', 'silver', 'other')),
  product_name      text,
  quantity          int    not null check (quantity > 0),
  amount            numeric(12, 2) not null check (amount >= 0),
  currency          text   not null check (currency in ('NIO', 'USD')),
  payment_method    text   not null check (payment_method in ('cash', 'card')),
  metal_price_id    bigint references public.metal_prices (id),
  purity            text,
  grams             numeric(10, 2) check (grams > 0),
  price_per_gram    numeric(12, 2),
  exchange_rate     numeric(10, 4),
  suggested_amount  numeric(12, 2),
  -- Review.
  reviewed_by       uuid references public.profiles (id),
  reviewed_at       timestamptz,
  review_note       text,
  previous          jsonb  -- the sale as it was before an approved edit
);

create index sale_edit_requests_sale_idx on public.sale_edit_requests (sale_id, created_at);
create unique index sale_edit_requests_one_pending on public.sale_edit_requests (sale_id) where status = 'pending';

alter table public.sale_edit_requests enable row level security;

create policy sale_edit_requests_select on public.sale_edit_requests
  for select to authenticated
  using (public.is_owner() or (requested_by = auth.uid() and public.is_active_user()));

grant select on public.sale_edit_requests to authenticated;

-- Internal: applies an edit request to its sale (stock included). Not callable from the API.
create function public.apply_sale_edit(p_request_id bigint)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  r       public.sale_edit_requests;
  v_sale  public.sales;
  v_track boolean;
begin
  select * into r from public.sale_edit_requests where id = p_request_id;
  select * into v_sale from public.sales where id = r.sale_id for update;
  if v_sale.voided then
    raise exception 'sale_voided';
  end if;

  select tracks_stock into v_track from public.categories where id = r.category_id;

  -- Stock: move only the difference between what the sale holds now and what it should hold.
  insert into public.inventory_movements (category_id, material, delta, reason, sale_id, user_id, note)
  select d.category_id, d.material, d.delta, 'edit', v_sale.id, auth.uid(), r.reason
    from (
      select coalesce(w.category_id, c.category_id) as category_id,
             coalesce(w.material, c.material)       as material,
             coalesce(w.delta, 0) - coalesce(c.delta, 0) as delta
        from (select r.category_id, r.material, -r.quantity as delta where v_track) w
        full join (
          select m.category_id, m.material, sum(m.delta)::int as delta
            from public.inventory_movements m
           where m.sale_id = v_sale.id
           group by m.category_id, m.material
        ) c on c.category_id = w.category_id and c.material = w.material
    ) d
   where d.delta <> 0;

  update public.sale_edit_requests set previous = to_jsonb(v_sale) where id = r.id;

  update public.sales
     set category_id      = r.category_id,
         material         = r.material,
         product_name     = r.product_name,
         quantity         = r.quantity,
         amount           = r.amount,
         currency         = r.currency,
         payment_method   = r.payment_method,
         metal_price_id   = r.metal_price_id,
         purity           = r.purity,
         grams            = r.grams,
         price_per_gram   = r.price_per_gram,
         exchange_rate    = r.exchange_rate,
         suggested_amount = r.suggested_amount,
         edited_at        = now(),
         edited_by        = auth.uid()
   where id = v_sale.id;
end;
$$;

-- Ask to correct a sale. Staff: only their own sales, and it waits for approval.
-- Owner or developer: applied at once. A new request replaces the caller's pending one.
create function public.request_sale_edit(
  p_sale_id         bigint,
  p_category_id     bigint,
  p_material        text,
  p_amount          numeric,
  p_currency        text,
  p_payment_method  text,
  p_quantity        int     default 1,
  p_product_name    text    default null,
  p_metal_price_id  bigint  default null,
  p_grams           numeric default null,
  p_reason          text    default null
)
returns public.sale_edit_requests
language plpgsql
security definer
set search_path = public
as $$
declare
  v_sale       public.sales;
  v_category   public.categories;
  v_price      public.metal_prices;
  v_rate       numeric;
  v_suggested  numeric;
  v_manager    boolean := public.is_owner();
  v_request    public.sale_edit_requests;
begin
  if not public.is_active_user() then
    raise exception 'not_authorized';
  end if;

  select * into v_sale from public.sales where id = p_sale_id;
  if not found or (not v_manager and v_sale.seller_id <> auth.uid()) then
    raise exception 'sale_not_found';
  end if;
  if v_sale.voided then
    raise exception 'sale_voided';
  end if;

  -- Same checks and price snapshot as record_sale.
  select * into v_category from public.categories where id = p_category_id and active;
  if not found then
    raise exception 'invalid_category';
  end if;

  if p_material is null or not (p_material = any (v_category.materials)) then
    raise exception 'invalid_material';
  end if;

  if p_amount is null or p_amount < 0 then
    raise exception 'invalid_amount';
  end if;

  if p_material in ('gold', 'silver') then
    if p_grams is null or p_grams <= 0 then
      raise exception 'invalid_grams';
    end if;

    select * into v_price
      from public.metal_prices
     where id = p_metal_price_id and metal = p_material and active;
    if not found then
      raise exception 'invalid_metal_price';
    end if;

    if p_currency = 'USD' then
      select exchange_rate into v_rate from public.app_settings where id = 1;
    end if;

    if v_price.price_per_gram is not null then
      v_suggested := round(p_grams * v_price.price_per_gram, 2);
      if p_currency = 'USD' then
        v_suggested := case when v_rate is null then null else round(v_suggested / v_rate, 2) end;
      end if;
    end if;
  elsif p_grams is not null or p_metal_price_id is not null then
    raise exception 'grams_only_for_gold_or_silver';
  end if;

  -- Replace an earlier pending request (the caller's own, or any if a manager edits).
  update public.sale_edit_requests
     set status = 'cancelled', reviewed_by = auth.uid(), reviewed_at = now()
   where sale_id = p_sale_id
     and status = 'pending'
     and (v_manager or requested_by = auth.uid());

  if exists (select 1 from public.sale_edit_requests where sale_id = p_sale_id and status = 'pending') then
    raise exception 'edit_already_pending';
  end if;

  insert into public.sale_edit_requests (
    sale_id, requested_by, reason, category_id, material, product_name, quantity, amount, currency,
    payment_method, metal_price_id, purity, grams, price_per_gram, exchange_rate, suggested_amount
  )
  values (
    p_sale_id, auth.uid(), nullif(trim(p_reason), ''), p_category_id, p_material,
    nullif(trim(p_product_name), ''), coalesce(p_quantity, 1), p_amount, p_currency, p_payment_method,
    v_price.id, v_price.purity, p_grams, v_price.price_per_gram, v_rate, v_suggested
  )
  returning * into v_request;

  if v_manager then
    perform public.apply_sale_edit(v_request.id);
    update public.sale_edit_requests
       set status = 'approved', reviewed_by = auth.uid(), reviewed_at = now()
     where id = v_request.id
    returning * into v_request;
  end if;

  return v_request;
end;
$$;

-- Approve or reject a pending request (owner or developer).
create function public.review_sale_edit(p_request_id bigint, p_approve boolean, p_note text default null)
returns public.sale_edit_requests
language plpgsql
security definer
set search_path = public
as $$
declare
  v_request public.sale_edit_requests;
begin
  if not public.is_owner() then
    raise exception 'not_authorized';
  end if;

  select * into v_request from public.sale_edit_requests where id = p_request_id for update;
  if not found or v_request.status <> 'pending' then
    raise exception 'request_not_pending';
  end if;

  if p_approve then
    perform public.apply_sale_edit(v_request.id);
  end if;

  update public.sale_edit_requests
     set status      = case when p_approve then 'approved' else 'rejected' end,
         reviewed_by = auth.uid(),
         reviewed_at = now(),
         review_note = nullif(trim(p_note), '')
   where id = v_request.id
  returning * into v_request;

  return v_request;
end;
$$;

-- void_sale: reverse whatever stock the sale holds now (edits may have moved it)
-- and close any pending edit request.
create or replace function public.void_sale(p_sale_id bigint, p_reason text default null)
returns public.sales
language plpgsql
security definer
set search_path = public
as $$
declare
  v_sale public.sales;
begin
  if not public.is_owner() then
    raise exception 'not_authorized';
  end if;

  update public.sales
     set voided = true,
         voided_by = auth.uid(),
         voided_at = now(),
         void_reason = nullif(trim(p_reason), '')
   where id = p_sale_id
     and not voided
  returning * into v_sale;

  if v_sale.id is null then
    raise exception 'sale_not_found_or_already_voided';
  end if;

  insert into public.inventory_movements (category_id, material, delta, reason, sale_id, user_id, note)
  select m.category_id, m.material, -sum(m.delta)::int, 'void', v_sale.id, auth.uid(), v_sale.void_reason
    from public.inventory_movements m
   where m.sale_id = v_sale.id
   group by m.category_id, m.material
  having sum(m.delta) <> 0;

  update public.sale_edit_requests
     set status = 'cancelled', reviewed_by = auth.uid(), reviewed_at = now()
   where sale_id = v_sale.id
     and status = 'pending';

  return v_sale;
end;
$$;

-- -----------------------------------------------------------------------------
-- 3. Password help requests
-- -----------------------------------------------------------------------------

create table public.password_requests (
  id           bigint generated always as identity primary key,
  created_at   timestamptz not null default now(),
  user_id      uuid not null references public.profiles (id) on delete cascade,
  status       text not null default 'pending' check (status in ('pending', 'done', 'dismissed')),
  resolved_by  uuid references public.profiles (id),
  resolved_at  timestamptz
);

create unique index password_requests_one_pending on public.password_requests (user_id) where status = 'pending';

alter table public.password_requests enable row level security;

create policy password_requests_select on public.password_requests
  for select to authenticated
  using (public.can_manage_user(user_id));

grant select on public.password_requests to authenticated;
-- The Edge Function marks a request done when it resets that password.
grant select, update (status, resolved_by, resolved_at) on public.password_requests to service_role;

-- From the login page (no session). Always answers the same way, so it can't be
-- used to find out which usernames exist.
create function public.request_password_help(p_username text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user_id uuid;
begin
  -- Stop a flood of requests from filling the list.
  if (select count(*) from public.password_requests where status = 'pending') >= 50 then
    return;
  end if;

  select id into v_user_id
    from public.profiles
   where username = lower(trim(p_username))
     and active
     and role <> 'developer';
  if v_user_id is null then
    return;
  end if;

  insert into public.password_requests (user_id)
  values (v_user_id)
  on conflict (user_id) where status = 'pending' do nothing;
end;
$$;

-- "Descartar" in Avisos.
create function public.dismiss_password_request(p_request_id bigint)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.password_requests
     set status = 'dismissed', resolved_by = auth.uid(), resolved_at = now()
   where id = p_request_id
     and status = 'pending'
     and public.can_manage_user(user_id);
  if not found then
    raise exception 'not_authorized';
  end if;
end;
$$;

-- Badge on the "Avisos" tab.
create function public.pending_notices()
returns table (sale_edits int, password_requests int)
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if not public.is_owner() then
    raise exception 'not_authorized';
  end if;

  return query
    select (select count(*)::int from public.sale_edit_requests where status = 'pending'),
           (select count(*)::int from public.password_requests p
             where p.status = 'pending' and public.can_manage_user(p.user_id));
end;
$$;

-- -----------------------------------------------------------------------------
-- Function permissions
-- -----------------------------------------------------------------------------

revoke execute on function public.is_developer()                from public, anon;
revoke execute on function public.can_manage_user(uuid)         from public, anon;
revoke execute on function public.apply_sale_edit(bigint)       from public, anon, authenticated;
revoke execute on function public.request_sale_edit(bigint, bigint, text, numeric, text, text, int, text, bigint, numeric, text) from public, anon;
revoke execute on function public.review_sale_edit(bigint, boolean, text) from public, anon;
revoke execute on function public.request_password_help(text)   from public;
revoke execute on function public.dismiss_password_request(bigint) from public, anon;
revoke execute on function public.pending_notices()             from public, anon;

grant execute on function public.is_developer()                to authenticated;
grant execute on function public.can_manage_user(uuid)         to authenticated;
grant execute on function public.request_sale_edit(bigint, bigint, text, numeric, text, text, int, text, bigint, numeric, text) to authenticated;
grant execute on function public.review_sale_edit(bigint, boolean, text) to authenticated;
grant execute on function public.request_password_help(text)   to anon, authenticated;
grant execute on function public.dismiss_password_request(bigint) to authenticated;
grant execute on function public.pending_notices()             to authenticated;

commit;

-- =============================================================================
-- AFTER this runs: make Susan the developer (once).
--   1. In the app, the owner creates her account in Administración → Usuarios
--      (it starts as an employee), e.g. username "susan".
--   2. Supabase > SQL Editor:
--        update public.profiles set role = 'developer' where username = 'susan';
-- =============================================================================
