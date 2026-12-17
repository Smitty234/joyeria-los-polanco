-- =============================================================================
-- Joyería Los Polanco: gold/silver pricing, materials and stock per material
-- Run once after 0002_grants.sql: Dashboard > SQL Editor > New query > paste > Run.
-- It must run BEFORE any sale or stock movement exists (it replaces the seed
-- categories) and stops with an error otherwise.
--
-- What changes:
--   * Every sale has a material: gold, silver or other. Each category says
--     which materials it offers (the owner can change this).
--   * Gold and silver are sold by weight. The owner keeps a price per gram in
--     C$ for each purity (gold 10K/14K/18K, silver 925; more can be added) and
--     one C$-per-US$ exchange rate. record_sale stores grams, the price per gram
--     and the rate used, plus the suggested amount. The amount charged stays
--     free (the app offers ±5/10/15/20 % buttons).
--   * Stock is counted per category AND material (new table `stock`).
--     Categories with tracks_stock = false (the repair service) never move stock.
--   * New category list (see the seed at the bottom).
-- =============================================================================

begin;

do $$
begin
  if exists (select 1 from public.sales) or exists (select 1 from public.inventory_movements) then
    raise exception '0003 replaces the seed categories and must run before any sale or stock movement exists.';
  end if;
end;
$$;

-- -----------------------------------------------------------------------------
-- Drop what is rebuilt below (functions whose signatures or logic change)
-- -----------------------------------------------------------------------------

drop function public.record_sale(bigint, numeric, text, text, int, text);
drop function public.adjust_stock(bigint, int, text, text);
drop function public.sales_summary(timestamptz, timestamptz);
drop trigger inventory_movements_apply on public.inventory_movements;
drop function public.apply_inventory_movement();

-- -----------------------------------------------------------------------------
-- Categories: materials offered, whether stock is tracked; stock moves out.
-- -----------------------------------------------------------------------------

delete from public.categories;

alter table public.categories drop column stock_qty;

alter table public.categories
  add column materials    text[]  not null default array['gold', 'silver', 'other'],
  add column tracks_stock boolean not null default true,
  add constraint categories_materials_check
    check (cardinality(materials) > 0 and materials <@ array['gold', 'silver', 'other']);

grant insert (materials, tracks_stock), update (materials, tracks_stock)
  on public.categories to authenticated;

-- -----------------------------------------------------------------------------
-- Stock per category and material, kept in sync from inventory_movements.
-- A missing row means 0.
-- -----------------------------------------------------------------------------

create table public.stock (
  category_id  bigint not null references public.categories (id),
  material     text   not null check (material in ('gold', 'silver', 'other')),
  qty          int    not null default 0,
  updated_at   timestamptz not null default now(),
  primary key (category_id, material)
);

alter table public.inventory_movements
  add column material text not null check (material in ('gold', 'silver', 'other'));

create function public.apply_inventory_movement()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.stock as s (category_id, material, qty, updated_at)
  values (new.category_id, new.material, new.delta, now())
  on conflict (category_id, material)
  do update set qty = s.qty + excluded.qty, updated_at = now();
  return new;
end;
$$;

create trigger inventory_movements_apply
after insert on public.inventory_movements
for each row execute function public.apply_inventory_movement();

-- -----------------------------------------------------------------------------
-- Metal prices (C$ per gram) and the exchange rate (C$ per 1 US$)
-- -----------------------------------------------------------------------------

create table public.metal_prices (
  id              bigint generated always as identity primary key,
  metal           text not null check (metal in ('gold', 'silver')),
  purity          text not null check (length(trim(purity)) > 0),  -- '10K', '14K', '925', ...
  price_per_gram  numeric(12, 2) check (price_per_gram > 0),       -- C$; null = not set yet
  sort_order      int not null default 0,
  active          boolean not null default true,
  updated_at      timestamptz not null default now(),
  updated_by      uuid references public.profiles (id),
  unique (metal, purity)
);

create table public.app_settings (
  id             int primary key default 1 check (id = 1),  -- single row
  exchange_rate  numeric(10, 4) check (exchange_rate > 0),  -- C$ per 1 US$; null = not set yet
  updated_at     timestamptz not null default now(),
  updated_by     uuid references public.profiles (id)
);

insert into public.app_settings (id) values (1);

create function public.stamp_updated()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  new.updated_at := now();
  new.updated_by := auth.uid();
  return new;
end;
$$;

create trigger metal_prices_stamp
before update on public.metal_prices
for each row execute function public.stamp_updated();

create trigger app_settings_stamp
before update on public.app_settings
for each row execute function public.stamp_updated();

-- -----------------------------------------------------------------------------
-- Sales: material, weight and the price snapshot used for the suggestion
-- -----------------------------------------------------------------------------

alter table public.sales
  add column material          text not null check (material in ('gold', 'silver', 'other')),
  add column metal_price_id    bigint references public.metal_prices (id),
  add column purity            text,            -- copied from metal_prices
  add column grams             numeric(10, 2) check (grams > 0),
  add column price_per_gram    numeric(12, 2),  -- C$ per gram at the time of sale
  add column exchange_rate     numeric(10, 4),  -- C$ per US$ used, only for USD metal sales
  add column suggested_amount  numeric(12, 2),  -- grams × price, in the sale currency
  add constraint sales_metal_fields_check check (
       (material = 'other' and grams is null and metal_price_id is null)
    or (material in ('gold', 'silver') and grams is not null and metal_price_id is not null)
  );

-- -----------------------------------------------------------------------------
-- Row-Level Security and privileges for the new tables
-- -----------------------------------------------------------------------------

alter table public.stock        enable row level security;
alter table public.metal_prices enable row level security;
alter table public.app_settings enable row level security;

revoke all on public.stock, public.metal_prices, public.app_settings from anon, authenticated;

-- stock: owner only, read only (changes go through the RPCs).
create policy stock_select_owner on public.stock
  for select to authenticated
  using (public.is_owner());

grant select on public.stock to authenticated;

-- metal_prices / app_settings: every active user reads them (the sale screen
-- needs them); only the owner changes them.
create policy metal_prices_select on public.metal_prices
  for select to authenticated
  using (public.is_active_user());

create policy metal_prices_insert_owner on public.metal_prices
  for insert to authenticated
  with check (public.is_owner());

create policy metal_prices_update_owner on public.metal_prices
  for update to authenticated
  using (public.is_owner())
  with check (public.is_owner());

create policy app_settings_select on public.app_settings
  for select to authenticated
  using (public.is_active_user());

create policy app_settings_update_owner on public.app_settings
  for update to authenticated
  using (public.is_owner())
  with check (public.is_owner());

grant select on public.metal_prices, public.app_settings to authenticated;
grant insert (metal, purity, price_per_gram, sort_order, active) on public.metal_prices to authenticated;
grant update (purity, price_per_gram, sort_order, active)        on public.metal_prices to authenticated;
grant usage on sequence public.metal_prices_id_seq to authenticated;
grant update (exchange_rate) on public.app_settings to authenticated;

-- -----------------------------------------------------------------------------
-- RPC: record a sale (employee or owner)
-- For gold/silver the server computes the suggested amount from the current
-- price; the client sends the amount actually charged (it may differ).
-- -----------------------------------------------------------------------------

create function public.record_sale(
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

-- -----------------------------------------------------------------------------
-- RPC: void a sale (owner only). Reverses the sale's stock movement, if any.
-- -----------------------------------------------------------------------------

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
  select m.category_id, m.material, -m.delta, 'void', v_sale.id, auth.uid(), v_sale.void_reason
    from public.inventory_movements m
   where m.sale_id = v_sale.id
     and m.reason = 'sale';

  return v_sale;
end;
$$;

-- -----------------------------------------------------------------------------
-- RPC: restock or adjust stock of one category + material (owner only).
-- Returns the new quantity.
-- -----------------------------------------------------------------------------

create function public.adjust_stock(
  p_category_id  bigint,
  p_material     text,
  p_delta        int,
  p_reason       text,
  p_note         text default null
)
returns int
language plpgsql
security definer
set search_path = public
as $$
declare
  v_category public.categories;
  v_qty      int;
begin
  if not public.is_owner() then
    raise exception 'not_authorized';
  end if;

  select * into v_category from public.categories where id = p_category_id;
  if not found then
    raise exception 'invalid_category';
  end if;

  if not v_category.tracks_stock then
    raise exception 'category_has_no_stock';
  end if;

  if p_material is null or not (p_material = any (v_category.materials)) then
    raise exception 'invalid_material';
  end if;

  if p_reason not in ('restock', 'adjustment') then
    raise exception 'invalid_reason';
  end if;

  if p_delta is null or p_delta = 0 then
    raise exception 'invalid_delta';
  end if;

  insert into public.inventory_movements (category_id, material, delta, reason, user_id, note)
  values (p_category_id, p_material, p_delta, p_reason, auth.uid(), nullif(trim(p_note), ''));

  select qty into v_qty from public.stock where category_id = p_category_id and material = p_material;
  return v_qty;
end;
$$;

-- -----------------------------------------------------------------------------
-- RPC: sales summary for [p_from, p_to) (owner only). Voided sales excluded.
-- Grouped by category × material × payment method × currency. The app sums
-- this for the "today's cash" card, the dashboard table and the charts.
-- -----------------------------------------------------------------------------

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
  total           numeric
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
    select c.id, c.name, s.material, s.payment_method, s.currency,
           count(*)::bigint, sum(s.quantity)::bigint, sum(s.grams), sum(s.amount)
      from public.sales s
      join public.categories c on c.id = s.category_id
     where not s.voided
       and s.created_at >= p_from
       and s.created_at <  p_to
     group by c.id, c.name, c.sort_order, s.material, s.payment_method, s.currency
     order by c.sort_order, c.name, s.material, s.currency, s.payment_method;
end;
$$;

-- -----------------------------------------------------------------------------
-- Function permissions: logged-in users only (never anon).
-- -----------------------------------------------------------------------------

revoke execute on function public.record_sale(bigint, text, numeric, text, text, int, text, bigint, numeric) from public, anon;
revoke execute on function public.adjust_stock(bigint, text, int, text, text)                               from public, anon;
revoke execute on function public.sales_summary(timestamptz, timestamptz)                                   from public, anon;
revoke execute on function public.apply_inventory_movement()                                                from public, anon, authenticated;
revoke execute on function public.stamp_updated()                                                           from public, anon, authenticated;

grant execute on function public.record_sale(bigint, text, numeric, text, text, int, text, bigint, numeric) to authenticated;
grant execute on function public.adjust_stock(bigint, text, int, text, text)                               to authenticated;
grant execute on function public.sales_summary(timestamptz, timestamptz)                                   to authenticated;

-- -----------------------------------------------------------------------------
-- Seed data. The owner sets the prices and the exchange rate in the app.
-- -----------------------------------------------------------------------------

insert into public.metal_prices (metal, purity, sort_order) values
  ('gold',   '10K', 10),
  ('gold',   '14K', 20),
  ('gold',   '18K', 30),
  ('silver', '925', 40);

insert into public.categories (name, sort_order, materials, tracks_stock) values
  ('Collares',               10, array['gold', 'silver', 'other'], true),
  ('Aretes',                 20, array['gold', 'silver', 'other'], true),
  ('Anillos',                30, array['gold', 'silver', 'other'], true),
  ('Pulseras',               40, array['gold', 'silver', 'other'], true),
  ('Relojes',                50, array['gold', 'silver', 'other'], true),
  ('Lentes de sol',          60, array['gold', 'silver', 'other'], true),
  ('Dijes',                  70, array['gold', 'silver', 'other'], true),
  ('Material de empaque',    80, array['other'],                   true),
  -- Repairs and changes to any piece above; sells a service, so no stock.
  ('Servicio y reparación',  90, array['gold', 'silver', 'other'], false);

commit;
