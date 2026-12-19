-- =============================================================================
-- Joyería Los Polanco: past-date sales, several items per sale, and gifts
--
--   * sold_at: the day the sale belongs to. Summaries and lists use it.
--     created_at stays as the moment it was typed in. For a sale typed in on its
--     own day both are equal; a sale typed in later gets noon (Managua) of its day.
--   * ticket_id: items bought together share it. Each item is still one row in
--     sales, so stock, corrections and voids keep working per item.
--   * Gift: an item with amount 0. It moves stock like any sale.
--
-- record_sale keeps working, so a phone still running the previous version of
-- the app can go on selling.
-- =============================================================================

begin;

-- -----------------------------------------------------------------------------
-- Columns
-- -----------------------------------------------------------------------------

alter table public.sales add column sold_at timestamptz;
update public.sales set sold_at = created_at;
alter table public.sales
  alter column sold_at set default now(),
  alter column sold_at set not null,
  -- The default is evaluated per row, so every existing sale becomes its own ticket.
  add column ticket_id uuid not null default gen_random_uuid();

create index sales_sold_at_idx on public.sales (sold_at);
create index sales_ticket_idx  on public.sales (ticket_id);

-- The corrected date; null = the correction doesn't change the date.
alter table public.sale_edit_requests add column sold_at timestamptz;

-- -----------------------------------------------------------------------------
-- Internal: the moment stored for a sale of day p_day typed in at p_recorded.
-- -----------------------------------------------------------------------------

create function public.sale_moment(p_day date, p_recorded timestamptz)
returns timestamptz
language plpgsql
stable
set search_path = public
as $$
begin
  if p_day is null or p_day = (p_recorded at time zone 'America/Managua')::date then
    return p_recorded;
  end if;
  -- Not in the future; the lower bound catches typos such as the year 0026.
  if p_day > (now() at time zone 'America/Managua')::date or p_day < date '2020-01-01' then
    raise exception 'invalid_date';
  end if;
  return (p_day + time '12:00') at time zone 'America/Managua';
end;
$$;

-- -----------------------------------------------------------------------------
-- RPC: record one sale with one or more items (all of them or none).
-- p_items: [{ category_id, material, amount, quantity, product_name, metal_price_id, grams }]
-- Each item goes through record_sale, which checks it and moves its stock.
-- -----------------------------------------------------------------------------

create function public.record_ticket(
  p_items           jsonb,
  p_currency        text,
  p_payment_method  text,
  p_sold_on         date default null   -- null = today
)
returns setof public.sales
language plpgsql
security definer
set search_path = public
as $$
declare
  v_ticket  uuid := gen_random_uuid();
  v_moment  timestamptz;
  v_item    record;
  v_sale    public.sales;
begin
  if not public.is_active_user() then
    raise exception 'not_authorized';
  end if;

  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) not between 1 and 50 then
    raise exception 'invalid_items';
  end if;

  v_moment := public.sale_moment(p_sold_on, now());

  for v_item in
    select *
      from jsonb_to_recordset(p_items) as x(
        category_id bigint, material text, amount numeric, quantity int,
        product_name text, metal_price_id bigint, grams numeric
      )
  loop
    if v_item.amount is null or v_item.amount < 0 then
      raise exception 'invalid_amount';
    end if;

    v_sale := public.record_sale(
      v_item.category_id, v_item.material, v_item.amount, p_currency, p_payment_method,
      v_item.quantity, v_item.product_name, v_item.metal_price_id, v_item.grams
    );

    update public.sales
       set ticket_id = v_ticket, sold_at = v_moment
     where id = v_sale.id
    returning * into v_sale;

    return next v_sale;
  end loop;
end;
$$;

-- -----------------------------------------------------------------------------
-- RPC: void every item of a sale that isn't voided yet (owner or developer).
-- Returns how many items were voided.
-- -----------------------------------------------------------------------------

create function public.void_ticket(p_ticket_id uuid, p_reason text default null)
returns int
language plpgsql
security definer
set search_path = public
as $$
declare
  v_id     bigint;
  v_count  int := 0;
begin
  if not public.is_owner() then
    raise exception 'not_authorized';
  end if;

  for v_id in select id from public.sales where ticket_id = p_ticket_id and not voided order by id loop
    perform public.void_sale(v_id, p_reason);
    v_count := v_count + 1;
  end loop;

  if v_count = 0 then
    raise exception 'sale_not_found_or_already_voided';
  end if;
  return v_count;
end;
$$;

-- -----------------------------------------------------------------------------
-- Corrections can change the date too (same as 0005 plus sold_at).
-- -----------------------------------------------------------------------------

create or replace function public.apply_sale_edit(p_request_id bigint)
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
         sold_at          = coalesce(r.sold_at, sold_at),
         edited_at        = now(),
         edited_by        = auth.uid()
   where id = v_sale.id;
end;
$$;

drop function public.request_sale_edit(bigint, bigint, text, numeric, text, text, int, text, bigint, numeric, text);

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
-- Summary: by the day of the sale. New columns:
--   tickets     sales (not items) with something paid. Each ticket is counted once
--               per currency, on its first paid item, so adding up the groups is right.
--   gift_items  pieces given away (amount 0).
-- -----------------------------------------------------------------------------

drop function public.sales_summary(timestamptz, timestamptz);

create function public.sales_summary(p_from timestamptz, p_to timestamptz)
returns table (
  category_id     bigint,
  category_name   text,
  material        text,
  payment_method  text,
  currency        text,
  sales_count     bigint,
  items           bigint,
  grams           numeric,
  total           numeric,
  tickets         bigint,
  gift_items      bigint
)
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
    with lines as (
      select l.category_id, l.material, l.payment_method, l.currency, l.quantity, l.grams, l.amount,
             row_number() over (partition by l.ticket_id, l.currency, l.amount > 0 order by l.id) as n
        from public.sales l
       where not l.voided
         and l.sold_at >= p_from
         and l.sold_at <  p_to
    )
    select c.id, c.name, s.material, s.payment_method, s.currency,
           count(*)::bigint, sum(s.quantity)::bigint, sum(s.grams), sum(s.amount),
           count(*) filter (where s.amount > 0 and s.n = 1)::bigint,
           coalesce(sum(s.quantity) filter (where s.amount = 0), 0)::bigint
      from lines s
      join public.categories c on c.id = s.category_id
     group by c.id, c.name, c.sort_order, s.material, s.payment_method, s.currency
     order by c.sort_order, c.name, s.material, s.currency, s.payment_method;
end;
$$;

-- -----------------------------------------------------------------------------
-- Function permissions: logged-in users only (never anon).
-- -----------------------------------------------------------------------------

revoke execute on function public.sale_moment(date, timestamptz)                from public, anon, authenticated;
revoke execute on function public.record_ticket(jsonb, text, text, date)        from public, anon;
revoke execute on function public.void_ticket(uuid, text)                       from public, anon;
revoke execute on function public.request_sale_edit(bigint, bigint, text, numeric, text, text, int, text, bigint, numeric, text, date) from public, anon;
revoke execute on function public.sales_summary(timestamptz, timestamptz)       from public, anon;

grant execute on function public.record_ticket(jsonb, text, text, date)         to authenticated;
grant execute on function public.void_ticket(uuid, text)                        to authenticated;
grant execute on function public.request_sale_edit(bigint, bigint, text, numeric, text, text, int, text, bigint, numeric, text, date) to authenticated;
grant execute on function public.sales_summary(timestamptz, timestamptz)        to authenticated;

commit;
