-- =============================================================================
-- Joyería Los Polanco: privileges for the create-user Edge Function, and a
-- keep-alive ping.
-- Applied by .github/workflows/supabase.yml (or paste into the SQL Editor).
-- =============================================================================

-- -----------------------------------------------------------------------------
-- The create-user Edge Function (supabase/functions/create-user) uses the
-- service role to read the caller's profile and to (de)activate accounts.
-- This project grants API roles nothing by default (see 0002), and the service
-- role bypasses RLS but still needs table privileges.
-- -----------------------------------------------------------------------------

grant usage on schema public to service_role;
grant select on public.profiles to service_role;
grant update (active) on public.profiles to service_role;

-- -----------------------------------------------------------------------------
-- Keep-alive: Supabase pauses free projects after 7 days without activity
-- (e.g. when the shop closes for holidays). The daily GitHub Actions job
-- (.github/workflows/keepalive.yml) calls this with the public key so the
-- database sees a real query. It reveals nothing but the server time.
-- anon still has no access to any table.
-- -----------------------------------------------------------------------------

create or replace function public.ping()
returns timestamptz
language sql
stable
as $$
  select now();
$$;

grant usage on schema public to anon;
revoke execute on function public.ping() from public;
grant execute on function public.ping() to anon, authenticated;
