-- =============================================================================
-- Joyería Los Polanco: cash received and change given
--
-- A customer may pay a C$ sale with dollars and get the change in C$. The sale
-- stays in its own currency, but the drawer gains dollars and loses córdobas.
-- record_ticket can now store what was received and the change, and cash_drawer
-- tells how much cash really moved per currency.
--
-- The difference with "the sale was paid in its own currency" is stored as an
-- exchange (exchange_usd, exchange_nio). Example: C$ 1,000 paid with US$ 50 and
-- C$ 830 back is +50 US$ and -1,830 C$, so the drawer moves +50 US$ and
-- 1,000 - 1,830 = -830 C$. A later price correction or the void of one item
-- changes only the sale's part.
--
-- Like payment_method, these values belong to the whole sale and are repeated
-- on each of its items. Null = nothing was typed (paid in the sale's currency).
-- =============================================================================

begin;

alter table public.sales
  add column received_usd   numeric(12, 2) check (received_usd >= 0),
  add column received_nio   numeric(12, 2) check (received_nio >= 0),
  add column change_nio     numeric(12, 2) check (change_nio >= 0),
  add column received_rate  numeric(10, 4),  -- C$ per US$ used for the change
  add column paid_currency  text,            -- the sale's currency when it was paid
  add column exchange_usd   numeric(12, 2),
  add column exchange_nio   numeric(12, 2);

-- -----------------------------------------------------------------------------
-- RPC: record_ticket (same as 0007 plus p_cash)
-- p_cash: { received_usd, received_nio, change_nio, rate } or null
-- -----------------------------------------------------------------------------

drop function public.record_ticket(jsonb, text, text, date);

create function public.record_ticket(
  p_items           jsonb,
  p_currency        text,
  p_payment_method  text,
  p_sold_on         date  default null,  -- null = today
  p_cash            jsonb default null   -- what the customer handed over and the change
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
  v_total   numeric := 0;
  v_usd     numeric;
  v_nio     numeric;
  v_change  numeric;
  v_rate    numeric;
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
    v_total := v_total + v_sale.amount;

    update public.sales
       set ticket_id = v_ticket, sold_at = v_moment
     where id = v_sale.id;
  end loop;

  if p_cash is not null and jsonb_typeof(p_cash) <> 'null' then
    v_usd    := round(coalesce((p_cash->>'received_usd')::numeric, 0), 2);
    v_nio    := round(coalesce((p_cash->>'received_nio')::numeric, 0), 2);
    v_change := round(coalesce((p_cash->>'change_nio')::numeric, 0), 2);
    v_rate   := (p_cash->>'rate')::numeric;

    -- The change must match what was received (5 cents of slack for rounding).
    -- The rate comes from the screen, because that is the change the customer got.
    if p_payment_method <> 'cash' or v_total <= 0
       or v_usd < 0 or v_nio < 0 or v_change < 0 or v_usd + v_nio <= 0
       or ((v_usd > 0 or p_currency = 'USD') and coalesce(v_rate, 0) <= 0)
       or abs(v_usd * coalesce(v_rate, 0) + v_nio - v_change
              - case when p_currency = 'USD' then v_total * v_rate else v_total end) > 0.05
    then
      raise exception 'invalid_payment';
    end if;

    update public.sales
       set received_usd  = v_usd,
           received_nio  = v_nio,
           change_nio    = v_change,
           received_rate = v_rate,
           paid_currency = p_currency,
           exchange_usd  = v_usd - case when p_currency = 'USD' then v_total else 0 end,
           exchange_nio  = v_nio - v_change - case when p_currency = 'NIO' then v_total else 0 end
     where ticket_id = v_ticket;
  end if;

  return query select * from public.sales where ticket_id = v_ticket order by id;
end;
$$;

-- -----------------------------------------------------------------------------
-- RPC: cash that moved in the drawer in [p_from, p_to) (owner or developer).
-- One row per currency. Cash in the drawer = sales + exchange.
--   sales     cash sales charged in that currency, without voided ones
--   exchange  dollars received for C$ sales, change given in C$, and so on
-- The exchange is counted once per sale, on its first item still paid in cash.
-- It stops counting when the sale is fully voided or corrected to card, or when
-- that item is corrected to the other currency.
-- -----------------------------------------------------------------------------

create function public.cash_drawer(p_from timestamptz, p_to timestamptz)
returns table (currency text, sales numeric, exchange numeric)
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
           case when k.code = 'USD' then m.usd else m.nio end
      from (values ('NIO'), ('USD')) as k(code)
     cross join moved m;
end;
$$;

revoke execute on function public.record_ticket(jsonb, text, text, date, jsonb) from public, anon;
revoke execute on function public.cash_drawer(timestamptz, timestamptz)         from public, anon;

grant execute on function public.record_ticket(jsonb, text, text, date, jsonb)  to authenticated;
grant execute on function public.cash_drawer(timestamptz, timestamptz)          to authenticated;

commit;
