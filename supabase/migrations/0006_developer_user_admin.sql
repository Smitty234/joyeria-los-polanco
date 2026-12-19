-- =============================================================================
-- Joyería Los Polanco: the developer deletes accounts, changes usernames and roles
-- Applied by .github/workflows/supabase.yml.
--
-- All three go through the create-user Edge Function (service key), which only
-- lets the developer use them. This migration gives that function what it needs:
--   * profiles.deleted_at: an account with history (sales, stock moves, reviews)
--     can't be removed without losing records, so it is "retired" instead: no
--     login, hidden from the user list, its old sales keep the name.
--   * user_has_history(id): decides between a full delete and retiring.
--   * the service role may change username, role and deleted_at.
-- =============================================================================

begin;

alter table public.profiles add column deleted_at timestamptz;

grant update (username, role, deleted_at) on public.profiles to service_role;

-- Whether anything in the books points at this person.
create function public.user_has_history(p_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (select 1 from public.sales where p_user_id in (seller_id, voided_by, edited_by))
      or exists (select 1 from public.inventory_movements where user_id = p_user_id)
      or exists (select 1 from public.sale_edit_requests where p_user_id in (requested_by, reviewed_by))
      or exists (select 1 from public.password_requests where resolved_by = p_user_id)
      or exists (select 1 from public.metal_prices where updated_by = p_user_id)
      or exists (select 1 from public.app_settings where updated_by = p_user_id);
$$;

revoke execute on function public.user_has_history(uuid) from public, anon, authenticated;
grant execute on function public.user_has_history(uuid) to service_role;

commit;
