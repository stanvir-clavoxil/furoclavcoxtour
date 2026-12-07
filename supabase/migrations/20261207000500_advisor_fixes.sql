-- =====================================================================
-- Furoclav Celebration 2026 — 05: fixes from the Supabase advisors.
-- * auth_rls_initplan: evaluate auth.uid() once per query, not per row.
-- * rls_enabled_no_policy (INFO): employee_verification and rate_limits are
--   intentionally unreachable from the API (only SECURITY DEFINER RPCs touch
--   them). Make that explicit with deny-all policies.
-- =====================================================================
drop policy if exists admin_profiles_select on public.admin_profiles;
create policy admin_profiles_select on public.admin_profiles for select to authenticated
  using (user_id = (select auth.uid()) or (select public.is_admin()));

drop policy if exists admin_profiles_delete on public.admin_profiles;
create policy admin_profiles_delete on public.admin_profiles for delete to authenticated
  using ((select public.is_super_admin()) and user_id <> (select auth.uid()));

drop policy if exists verification_no_api_access on public.employee_verification;
create policy verification_no_api_access on public.employee_verification
  for all to anon, authenticated using (false) with check (false);

drop policy if exists rate_limits_no_api_access on public.rate_limits;
create policy rate_limits_no_api_access on public.rate_limits
  for all to anon, authenticated using (false) with check (false);
