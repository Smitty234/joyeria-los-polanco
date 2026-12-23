-- =============================================================================
-- Joyería Los Polanco: cash outs, services without grams, stock for employees
--
--   * cash_outs: cash taken from the drawer (water, snacks...) with a note.
--     Any active user records them; only the owner or developer voids them.
--     cash_drawer reports them so "Caja de hoy" subtracts them.
--   * Services (categories with tracks_stock = false) can be gold or silver
--     without grams. With grams, the purity is still required.
--   * Employees can read the stock. Changing it stays owner-only (adjust_stock),
--     and so does the movement history.
-- =============================================================================

begin;

-- -----------------------------------------------------------------------------
-- 1. Services without grams
-- -----------------------------------------------------------------------------

alter table public.sales drop constraint sales_metal_fields_check;
alter table public.sales add constraint sales_metal_fields_check check (
     (material = 'other' and grams is null and metal_price_id is null)
  or (material in ('gold', 'silver') and (grams is null) = (metal_price_id is null))
);

create or replace function public.record_sale(
  p_category_id     bigint,
  p_material        text,
  p_amount          numeric,
  p_currency        text,
  p_payment_method  text,
  p_quantity        int     default 1,
  p_product_name    text    default null,
  p_metal_price_id  bigint  default null,
  p_grams           numeric default null
)
returns public.sales
language plpgsql
security definer
set search_path = public
as $$
declare
  v_category   public.categories;
  v_price      public.metal_prices;
  v_rate       numeric;
  v_suggested  numeric;
  v_sale       public.sales;
begin
  if not public.is_active_user() then
    raise exception 'not_authorized';
  end if;

  select * into v_category from public.categories where id = p_category_id and active;
  if not found then
    raise exception 'invalid_category';
  end if;

  if p_material is null or not (p_material = any (v_category.materials)) then
    raise exception 'invalid_material';
  end if;

  -- Grams are optional for a service (a category without stock).
  if p_material in ('gold', 'silver') and (v_category.tracks_stock or p_grams is not null) then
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

    -- Suggested amount; stays null if the price or the needed rate is not set.
    if v_price.price_per_gram is not null then
      v_suggested := round(p_grams * v_price.price_per_gram, 2);
      if p_currency = 'USD' then
        v_suggested := case when v_rate is null then null else round(v_suggested / v_rate, 2) end;
      end if;
    end if;
  elsif p_grams is not null or p_metal_price_id is not null then
    raise exception 'grams_only_for_gold_or_silver';
  end if;

  insert into public.sales (
    category_id, material, product_name, quantity, amount, currency, payment_method, seller_id,
    metal_price_id, purity, grams, price_per_gram, exchange_rate, suggested_amount
  )
  values (
    p_category_id,
    p_material,
    nullif(trim(p_product_name), ''),
    coalesce(p_quantity, 1),
    p_amount,
    p_currency,
    p_payment_method,
    auth.uid(),
    v_price.id,
    v_price.purity,
    p_grams,
    v_price.price_per_gram,
    v_rate,
    v_suggested
  )
  returning * into v_sale;

  if v_category.tracks_stock then
    insert into public.inventory_movements (category_id, material, delta, reason, sale_id, user_id)
    values (v_sale.category_id, v_sale.material, -v_sale.quantity, 'sale', v_sale.id, auth.uid());
  end if;

  return v_sale;
end;
$$;

create or replace function public.request_sale_edit(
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
  p_reason          text    default null,
  p_sold_on         date    default null   -- null = keep the date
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
  v_sold_at    timestamptz;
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

  -- Grams are optional for a service (a category without stock).
  if p_material in ('gold', 'silver') and (v_category.tracks_stock or p_grams is not null) then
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

  -- Only a changed date is stored (an unchanged one keeps its exact time).
  if p_sold_on is not null and p_sold_on <> (v_sale.sold_at at time zone 'America/Managua')::date then
    v_sold_at := public.sale_moment(p_sold_on, v_sale.created_at);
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
    payment_method, metal_price_id, purity, grams, price_per_gram, exchange_rate, suggested_amount,
    sold_at
  )
  values (
    p_sale_id, auth.uid(), nullif(trim(p_reason), ''), p_category_id, p_material,
    nullif(trim(p_product_name), ''), coalesce(p_quantity, 1), p_amount, p_currency, p_payment_method,
    v_price.id, v_price.purity, p_grams, v_price.price_per_gram, v_rate, v_suggested,
    v_sold_at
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

-- -----------------------------------------------------------------------------
-- 2. Employees see the stock (read only)
-- -----------------------------------------------------------------------------

drop policy stock_select_owner on public.stock;
create policy stock_select on public.stock
  for select to authenticated
  using (public.is_active_user());

-- -----------------------------------------------------------------------------
-- 3. Cash outs
-- -----------------------------------------------------------------------------

create table public.cash_outs (
  id          bigint generated always as identity primary key,
  created_at  timestamptz not null default now(),
  user_id     uuid not null references public.profiles (id),
  amount      numeric(12, 2) not null check (amount > 0),  -- what left the drawer
  currency    text not null check (currency in ('NIO', 'USD')),
  note        text not null check (length(trim(note)) between 1 and 200),
  voided      boolean not null default false,
  voided_by   uuid references public.profiles (id),
  voided_at   timestamptz
);

create index cash_outs_created_at_idx on public.cash_outs (created_at);

alter table public.cash_outs enable row level security;
revoke all on public.cash_outs from anon, authenticated;

-- Everyone reads their own; the owner and developer read all. Writes only through the RPCs.
create policy cash_outs_select on public.cash_outs
  for select to authenticated
  using (public.is_owner() or (user_id = auth.uid() and public.is_active_user()));

grant select on public.cash_outs to authenticated;

create function public.record_cash_out(p_amount numeric, p_currency text, p_note text)
returns public.cash_outs
language plpgsql
security definer
set search_path = public
as $$
declare
  v_row public.cash_outs;
begin
  if not public.is_active_user() then
    raise exception 'not_authorized';
  end if;
  if p_amount is null or round(p_amount, 2) <= 0 then
    raise exception 'invalid_amount';
  end if;
  if length(trim(coalesce(p_note, ''))) not between 1 and 200 then
    raise exception 'invalid_note';
  end if;

  insert into public.cash_outs (user_id, amount, currency, note)
  values (auth.uid(), round(p_amount, 2), p_currency, trim(p_note))
  returning * into v_row;
  return v_row;
end;
$$;

create function public.void_cash_out(p_id bigint)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_owner() then
    raise exception 'not_authorized';
  end if;

  update public.cash_outs
     set voided = true, voided_by = auth.uid(), voided_at = now()
   where id = p_id and not voided;
  if not found then
    raise exception 'cash_out_not_found_or_already_voided';
  end if;
end;
$$;

-- Same as 0008 plus cash_out. Cash in the drawer = sales + exchange - cash_out.
drop function public.cash_drawer(timestamptz, timestamptz);

create function public.cash_drawer(p_from timestamptz, p_to timestamptz)
returns table (currency text, sales numeric, exchange numeric, cash_out numeric)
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
    with cash as (
      select s.id, s.ticket_id, s.currency, s.amount, s.paid_currency, s.exchange_usd, s.exchange_nio
        from public.sales s
       where not s.voided
         and s.payment_method = 'cash'
         and s.amount > 0
         and s.sold_at >= p_from
         and s.sold_at <  p_to
    ),
    moved as (
      select coalesce(sum(c.exchange_usd), 0) as usd, coalesce(sum(c.exchange_nio), 0) as nio
        from cash c
       where c.paid_currency = c.currency
         and not exists (
           select 1 from public.sales o
            where o.ticket_id = c.ticket_id and o.id < c.id
              and not o.voided and o.payment_method = 'cash' and o.amount > 0
         )
    )
    select k.code,
           coalesce((select sum(c.amount) from cash c where c.currency = k.code), 0),
           case when k.code = 'USD' then m.usd else m.nio end,
           coalesce((
             select sum(o.amount) from public.cash_outs o
              where not o.voided and o.currency = k.code and o.created_at >= p_from and o.created_at < p_to
           ), 0)
      from (values ('NIO'), ('USD')) as k(code)
     cross join moved m;
end;
$$;

-- A person with cash outs is retired instead of deleted (see 0006).
create or replace function public.user_has_history(p_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (select 1 from public.sales where p_user_id in (seller_id, voided_by, edited_by))
      or exists (select 1 from public.cash_outs where p_user_id in (user_id, voided_by))
      or exists (select 1 from public.inventory_movements where user_id = p_user_id)
      or exists (select 1 from public.sale_edit_requests where p_user_id in (requested_by, reviewed_by))
      or exists (select 1 from public.password_requests where resolved_by = p_user_id)
      or exists (select 1 from public.metal_prices where updated_by = p_user_id)
      or exists (select 1 from public.app_settings where updated_by = p_user_id);
$$;

revoke execute on function public.record_cash_out(numeric, text, text)  from public, anon;
revoke execute on function public.void_cash_out(bigint)                 from public, anon;
revoke execute on function public.cash_drawer(timestamptz, timestamptz) from public, anon;

grant execute on function public.record_cash_out(numeric, text, text)  to authenticated;
grant execute on function public.void_cash_out(bigint)                 to authenticated;
grant execute on function public.cash_drawer(timestamptz, timestamptz) to authenticated;

commit;
