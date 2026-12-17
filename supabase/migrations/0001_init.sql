-- =============================================================================
-- Joyería Los Polanco — initial schema
-- Run once in Supabase: Dashboard > SQL Editor > New query > paste > Run.
--
-- Model: everything is tracked per CATEGORY (no individual products).
--   profiles            one row per login (owner | employee)
--   categories          sale/inventory categories, holds current stock_qty
--   sales               every sale; never deleted, only voided by the owner
--   inventory_movements audit trail; a trigger keeps categories.stock_qty in sync
--
-- All writes to sales / inventory go through RPC functions (security definer)
-- so a sale and its stock movement are always saved together.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Tables
-- -----------------------------------------------------------------------------

create table public.profiles (
  id          uuid primary key references auth.users (id) on delete cascade,
  username    text not null unique,
  full_name   text not null default '',
  role        text not null default 'employee' check (role in ('owner', 'employee')),
  active      boolean not null default false,
  created_at  timestamptz not null default now()
);

create table public.categories (
  id          bigint generated always as identity primary key,
  name        text not null unique check (length(trim(name)) > 0),
  sort_order  int not null default 0,
  active      boolean not null default true,
  stock_qty   int not null default 0,
  created_at  timestamptz not null default now()
);

create table public.sales (
  id              bigint generated always as identity primary key,
  created_at      timestamptz not null default now(),
  category_id     bigint not null references public.categories (id),
  product_name    text,
  quantity        int not null default 1 check (quantity > 0),
  amount          numeric(12, 2) not null check (amount >= 0),  -- total charged for the line
  currency        text not null check (currency in ('NIO', 'USD')),
  payment_method  text not null check (payment_method in ('cash', 'card')),
  seller_id       uuid not null references public.profiles (id),
  voided          boolean not null default false,
  voided_by       uuid references public.profiles (id),
  voided_at       timestamptz,
  void_reason     text
);

create index sales_created_at_idx on public.sales (created_at);
create index sales_seller_created_at_idx on public.sales (seller_id, created_at);

create table public.inventory_movements (
  id           bigint generated always as identity primary key,
  created_at   timestamptz not null default now(),
  category_id  bigint not null references public.categories (id),
  delta        int not null check (delta <> 0),
  reason       text not null check (reason in ('sale', 'restock', 'adjustment', 'void')),
  sale_id      bigint references public.sales (id),
  user_id      uuid not null references public.profiles (id),
  note         text
);

create index inventory_movements_category_idx on public.inventory_movements (category_id, created_at);

-- -----------------------------------------------------------------------------
-- Keep categories.stock_qty in sync with the movement log
-- -----------------------------------------------------------------------------

create or replace function public.apply_inventory_movement()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.categories
     set stock_qty = stock_qty + new.delta
   where id = new.category_id;
  return new;
end;
$$;

create trigger inventory_movements_apply
after insert on public.inventory_movements
for each row execute function public.apply_inventory_movement();

-- -----------------------------------------------------------------------------
-- Create a profile automatically for every new auth user.
-- Role comes from app_metadata (only settable server-side with the service key),
-- never from user-editable metadata. Users created without app_metadata.role
-- (e.g. from the dashboard) start INACTIVE until the owner activates them.
-- -----------------------------------------------------------------------------

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_role text := coalesce(new.raw_app_meta_data ->> 'role', 'employee');
begin
  if v_role not in ('owner', 'employee') then
    v_role := 'employee';
  end if;

  insert into public.profiles (id, username, full_name, role, active)
  values (
    new.id,
    lower(split_part(new.email, '@', 1)),
    coalesce(new.raw_user_meta_data ->> 'full_name', ''),
    v_role,
    new.raw_app_meta_data ? 'role'
  );
  return new;
end;
$$;

create trigger on_auth_user_created
after insert on auth.users
for each row execute function public.handle_new_user();

-- -----------------------------------------------------------------------------
-- Role helpers
-- -----------------------------------------------------------------------------

create or replace function public.is_active_user()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (select 1 from public.profiles where id = auth.uid() and active);
$$;

create or replace function public.is_owner()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (select 1 from public.profiles where id = auth.uid() and active and role = 'owner');
$$;

-- -----------------------------------------------------------------------------
-- Row-Level Security
-- -----------------------------------------------------------------------------

alter table public.profiles            enable row level security;
alter table public.categories          enable row level security;
alter table public.sales               enable row level security;
alter table public.inventory_movements enable row level security;

-- profiles: everyone reads their own row; the owner reads and edits all.
create policy profiles_select on public.profiles
  for select to authenticated
  using (id = auth.uid() or public.is_owner());

create policy profiles_update_owner on public.profiles
  for update to authenticated
  using (public.is_owner())
  with check (public.is_owner());

-- categories: any active user reads; only the owner writes.
create policy categories_select on public.categories
  for select to authenticated
  using (public.is_active_user());

create policy categories_insert_owner on public.categories
  for insert to authenticated
  with check (public.is_owner());

create policy categories_update_owner on public.categories
  for update to authenticated
  using (public.is_owner())
  with check (public.is_owner());

-- stock_qty may only change through inventory_movements (adjust_stock / record_sale).
revoke insert, update on public.categories from authenticated, anon;
grant insert (name, sort_order, active) on public.categories to authenticated;
grant update (name, sort_order, active) on public.categories to authenticated;

-- sales: employees read their own; owner reads all. No direct writes (RPC only).
create policy sales_select on public.sales
  for select to authenticated
  using (public.is_owner() or (seller_id = auth.uid() and public.is_active_user()));

-- inventory_movements: owner only. No direct writes (RPC only).
create policy inventory_movements_select_owner on public.inventory_movements
  for select to authenticated
  using (public.is_owner());

-- profiles: only these columns are editable by the owner from the app.
revoke update on public.profiles from authenticated, anon;
grant update (full_name, role, active) on public.profiles to authenticated;

-- -----------------------------------------------------------------------------
-- RPC: record a sale (employee or owner)
-- -----------------------------------------------------------------------------

create or replace function public.record_sale(
  p_category_id    bigint,
  p_amount         numeric,
  p_currency       text,
  p_payment_method text,
  p_quantity       int  default 1,
  p_product_name   text default null
)
returns public.sales
language plpgsql
security definer
set search_path = public
as $$
declare
  v_sale public.sales;
begin
  if not public.is_active_user() then
    raise exception 'not_authorized';
  end if;

  if not exists (select 1 from public.categories where id = p_category_id and active) then
    raise exception 'invalid_category';
  end if;

  insert into public.sales (category_id, product_name, quantity, amount, currency, payment_method, seller_id)
  values (
    p_category_id,
    nullif(trim(p_product_name), ''),
    coalesce(p_quantity, 1),
    p_amount,
    p_currency,
    p_payment_method,
    auth.uid()
  )
  returning * into v_sale;

  insert into public.inventory_movements (category_id, delta, reason, sale_id, user_id)
  values (v_sale.category_id, -v_sale.quantity, 'sale', v_sale.id, auth.uid());

  return v_sale;
end;
$$;

-- -----------------------------------------------------------------------------
-- RPC: void a sale (owner only). Restores the stock.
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

  insert into public.inventory_movements (category_id, delta, reason, sale_id, user_id, note)
  values (v_sale.category_id, v_sale.quantity, 'void', v_sale.id, auth.uid(), v_sale.void_reason);

  return v_sale;
end;
$$;

-- -----------------------------------------------------------------------------
-- RPC: restock or adjust a category's stock (owner only). Returns new stock.
-- -----------------------------------------------------------------------------

create or replace function public.adjust_stock(
  p_category_id bigint,
  p_delta       int,
  p_reason      text,
  p_note        text default null
)
returns int
language plpgsql
security definer
set search_path = public
as $$
declare
  v_stock int;
begin
  if not public.is_owner() then
    raise exception 'not_authorized';
  end if;

  if p_reason not in ('restock', 'adjustment') then
    raise exception 'invalid_reason';
  end if;

  if p_delta is null or p_delta = 0 then
    raise exception 'invalid_delta';
  end if;

  insert into public.inventory_movements (category_id, delta, reason, user_id, note)
  values (p_category_id, p_delta, p_reason, auth.uid(), nullif(trim(p_note), ''));

  select stock_qty into v_stock from public.categories where id = p_category_id;
  return v_stock;
end;
$$;

-- -----------------------------------------------------------------------------
-- RPC: sales summary for a time range (owner only). Voided sales excluded.
-- The app computes [p_from, p_to) in America/Managua time.
-- -----------------------------------------------------------------------------

create or replace function public.sales_summary(p_from timestamptz, p_to timestamptz)
returns table (
  category_id    bigint,
  category_name  text,
  payment_method text,
  currency       text,
  sales_count    bigint,
  items          bigint,
  total          numeric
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
    select c.id, c.name, s.payment_method, s.currency,
           count(*)::bigint, sum(s.quantity)::bigint, sum(s.amount)
      from public.sales s
      join public.categories c on c.id = s.category_id
     where not s.voided
       and s.created_at >= p_from
       and s.created_at <  p_to
     group by c.id, c.name, c.sort_order, s.payment_method, s.currency
     order by c.sort_order, c.name, s.currency, s.payment_method;
end;
$$;

-- -----------------------------------------------------------------------------
-- Function permissions: logged-in users only (never anon).
-- -----------------------------------------------------------------------------

revoke execute on function public.record_sale(bigint, numeric, text, text, int, text) from public, anon;
revoke execute on function public.void_sale(bigint, text)                             from public, anon;
revoke execute on function public.adjust_stock(bigint, int, text, text)               from public, anon;
revoke execute on function public.sales_summary(timestamptz, timestamptz)             from public, anon;
revoke execute on function public.apply_inventory_movement()                          from public, anon, authenticated;
revoke execute on function public.handle_new_user()                                   from public, anon, authenticated;

grant execute on function public.record_sale(bigint, numeric, text, text, int, text) to authenticated;
grant execute on function public.void_sale(bigint, text)                             to authenticated;
grant execute on function public.adjust_stock(bigint, int, text, text)               to authenticated;
grant execute on function public.sales_summary(timestamptz, timestamptz)             to authenticated;

-- -----------------------------------------------------------------------------
-- Seed categories (the owner can rename / add / deactivate later in the app)
-- -----------------------------------------------------------------------------

insert into public.categories (name, sort_order) values
  ('Anillos',   10),
  ('Cadenas',   20),
  ('Aretes',    30),
  ('Pulseras',  40),
  ('Dijes',     50),
  ('Relojes',   60),
  ('Otros',     99);

-- =============================================================================
-- AFTER running this file — make the first owner (see docs/SETUP.md):
--   1. Authentication > Users > Add user > "Create new user"
--      email: <username>@lospolanco.app, a password, tick "Auto Confirm User".
--   2. Run:
--      update public.profiles
--         set role = 'owner', active = true, full_name = 'Nombre del dueño'
--       where username = '<username>';
-- =============================================================================
