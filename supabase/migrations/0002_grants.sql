-- =============================================================================
-- Joyería Los Polanco: table privileges for logged-in users
-- Run once after 0001_init.sql: Dashboard > SQL Editor > New query > paste > Run.
--
-- Newer Supabase projects no longer grant the API roles access to new tables
-- by default (a REST call as anon returned "permission denied for table
-- categories", not an empty list). Without these grants every query from the
-- app fails. Row-Level Security in 0001 still decides WHICH rows each user sees;
-- anon keeps no access at all.
-- =============================================================================

grant usage on schema public to authenticated;

-- Read access (rows are filtered by the RLS policies in 0001).
grant select on public.profiles, public.categories, public.sales, public.inventory_movements
  to authenticated;

-- The owner adds categories; the insert needs the identity sequence.
-- (Column-level insert/update grants on categories and profiles are in 0001.)
grant usage on sequence public.categories_id_seq to authenticated;

-- RLS policies call these helpers as the logged-in user.
grant execute on function public.is_owner(), public.is_active_user() to authenticated;
revoke execute on function public.is_owner(), public.is_active_user() from public, anon;
