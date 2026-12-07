-- =====================================================================
-- Furoclav Celebration 2026 — 03: reporting views, RLS, privileges
-- =====================================================================

-- ---------------------------------------------------------------------
-- Reporting views (security_invoker: RLS of the caller applies → admins only)
-- Summaries count ACTIVE employees only.
-- ---------------------------------------------------------------------
create or replace view public.v_employee_master with (security_invoker = true) as
select e.id, e.employee_code, e.full_name, e.designation, e.region_name, e.is_active,
       e.created_at, e.updated_at,
       t.size, t.submission_status, t.submitted_at, t.updated_at as size_updated_at,
       case when t.id is null then 'Pending' else 'Submitted' end as status
  from public.employees e
  left join public.tshirt_submissions t on t.employee_id = e.id;

create or replace view public.v_pending_employees with (security_invoker = true) as
select e.id, e.employee_code, e.full_name, e.designation, e.region_name
  from public.employees e
 where e.is_active
   and not exists (select 1 from public.tshirt_submissions t where t.employee_id = e.id);

create or replace view public.v_region_summary with (security_invoker = true) as
select e.region_name,
       count(*)::int                                   as total_employees,
       count(t.id)::int                                as submitted,
       (count(*) - count(t.id))::int                   as pending,
       round(100.0 * count(t.id) / nullif(count(*), 0), 1) as completion_pct,
       count(*) filter (where t.size = 'S')::int    as s,
       count(*) filter (where t.size = 'M')::int    as m,
       count(*) filter (where t.size = 'L')::int    as l,
       count(*) filter (where t.size = 'XL')::int   as xl,
       count(*) filter (where t.size = 'XXL')::int  as xxl,
       count(*) filter (where t.size = 'XXXL')::int as xxxl
  from public.employees e
  left join public.tshirt_submissions t on t.employee_id = e.id
 where e.is_active
 group by e.region_name;

create or replace view public.v_designation_summary with (security_invoker = true) as
select e.designation,
       count(*)::int                                   as total_employees,
       count(t.id)::int                                as submitted,
       (count(*) - count(t.id))::int                   as pending,
       count(*) filter (where t.size = 'S')::int    as s,
       count(*) filter (where t.size = 'M')::int    as m,
       count(*) filter (where t.size = 'L')::int    as l,
       count(*) filter (where t.size = 'XL')::int   as xl,
       count(*) filter (where t.size = 'XXL')::int  as xxl,
       count(*) filter (where t.size = 'XXXL')::int as xxxl
  from public.employees e
  left join public.tshirt_submissions t on t.employee_id = e.id
 where e.is_active
 group by e.designation;

create or replace view public.v_size_summary with (security_invoker = true) as
select z.size, z.sort_order, coalesce(c.qty, 0)::int as total_quantity
  from (values ('S',1),('M',2),('L',3),('XL',4),('XXL',5),('XXXL',6)) as z(size, sort_order)
  left join (
    select t.size, count(*) as qty
      from public.tshirt_submissions t
      join public.employees e on e.id = t.employee_id and e.is_active
     group by t.size
  ) c on c.size = z.size;

-- ---------------------------------------------------------------------
-- Row Level Security
-- ---------------------------------------------------------------------
alter table public.employees             enable row level security;
alter table public.employee_verification enable row level security;
alter table public.tshirt_submissions    enable row level security;
alter table public.admin_profiles        enable row level security;
alter table public.campaign_settings     enable row level security;
alter table public.audit_logs            enable row level security;
alter table public.campaign_analytics    enable row level security;
alter table public.rate_limits           enable row level security;

-- employees: admins read; admins/super_admins write; only super_admin hard-deletes
drop policy if exists employees_admin_select on public.employees;
create policy employees_admin_select on public.employees for select to authenticated using (public.is_admin());
drop policy if exists employees_admin_insert on public.employees;
create policy employees_admin_insert on public.employees for insert to authenticated with check (public.is_admin_writer());
drop policy if exists employees_admin_update on public.employees;
create policy employees_admin_update on public.employees for update to authenticated using (public.is_admin_writer()) with check (public.is_admin_writer());
drop policy if exists employees_super_delete on public.employees;
create policy employees_super_delete on public.employees for delete to authenticated using (public.is_super_admin());

-- tshirt_submissions
drop policy if exists submissions_admin_select on public.tshirt_submissions;
create policy submissions_admin_select on public.tshirt_submissions for select to authenticated using (public.is_admin());
drop policy if exists submissions_admin_insert on public.tshirt_submissions;
create policy submissions_admin_insert on public.tshirt_submissions for insert to authenticated with check (public.is_admin_writer());
drop policy if exists submissions_admin_update on public.tshirt_submissions;
create policy submissions_admin_update on public.tshirt_submissions for update to authenticated using (public.is_admin_writer()) with check (public.is_admin_writer());
drop policy if exists submissions_admin_delete on public.tshirt_submissions;
create policy submissions_admin_delete on public.tshirt_submissions for delete to authenticated using (public.is_admin_writer());

-- admin_profiles: you can see your own row; admins see all; only super_admin manages
drop policy if exists admin_profiles_select on public.admin_profiles;
create policy admin_profiles_select on public.admin_profiles for select to authenticated using (user_id = auth.uid() or public.is_admin());
drop policy if exists admin_profiles_insert on public.admin_profiles;
create policy admin_profiles_insert on public.admin_profiles for insert to authenticated with check (public.is_super_admin());
drop policy if exists admin_profiles_update on public.admin_profiles;
create policy admin_profiles_update on public.admin_profiles for update to authenticated using (public.is_super_admin()) with check (public.is_super_admin());
drop policy if exists admin_profiles_delete on public.admin_profiles;
create policy admin_profiles_delete on public.admin_profiles for delete to authenticated using (public.is_super_admin() and user_id <> auth.uid());

-- campaign_settings: public reads go through public_campaign_settings()
drop policy if exists settings_admin_select on public.campaign_settings;
create policy settings_admin_select on public.campaign_settings for select to authenticated using (public.is_admin());
drop policy if exists settings_admin_update on public.campaign_settings;
create policy settings_admin_update on public.campaign_settings for update to authenticated using (public.is_admin_writer()) with check (public.is_admin_writer());

-- audit_logs / analytics: read-only for admins; written only by definer functions/triggers
drop policy if exists audit_admin_select on public.audit_logs;
create policy audit_admin_select on public.audit_logs for select to authenticated using (public.is_admin());
drop policy if exists analytics_admin_select on public.campaign_analytics;
create policy analytics_admin_select on public.campaign_analytics for select to authenticated using (public.is_admin());

-- employee_verification and rate_limits: RLS on, NO policies → no client access at all.

-- ---------------------------------------------------------------------
-- Privileges (least privilege). Supabase grants broad defaults to the
-- anon/authenticated roles; we take them back explicitly.
-- ---------------------------------------------------------------------
revoke all on all tables    in schema public from anon, authenticated;
revoke all on all sequences in schema public from anon, authenticated;
revoke all on all functions in schema public from public, anon, authenticated;

grant usage on schema public to anon, authenticated;

-- Public (anonymous) API — the ONLY things an unauthenticated visitor can call
grant execute on function public.public_campaign_settings()                    to anon, authenticated;
grant execute on function public.lookup_employee(text, text, text)             to anon, authenticated;
grant execute on function public.submit_tshirt_size(text, text, text, text)    to anon, authenticated;
grant execute on function public.track_event(text)                             to anon, authenticated;

-- Pure helper functions used by row triggers when admins edit tables directly
grant execute on function public.normalize_employee_code(text) to authenticated;
grant execute on function public.clean_text(text)              to authenticated;

-- Admin API (each function re-checks admin rights inside)
grant execute on function public.is_admin()                                    to authenticated;
grant execute on function public.is_admin_writer()                             to authenticated;
grant execute on function public.is_super_admin()                              to authenticated;
grant execute on function public.admin_import_employees(jsonb, jsonb)          to authenticated;
grant execute on function public.admin_set_size(uuid, text, text)              to authenticated;
grant execute on function public.admin_reset_submission(uuid, text)            to authenticated;
grant execute on function public.admin_generate_pins(boolean)                  to authenticated;
grant execute on function public.admin_set_employee_pin(uuid, text)            to authenticated;
grant execute on function public.admin_verification_stats()                    to authenticated;
grant execute on function public.admin_log_export(text, integer)               to authenticated;

-- Table access for signed-in users (RLS above limits it to active admins)
grant select, insert, update, delete on public.employees          to authenticated;
grant select, insert, update, delete on public.tshirt_submissions to authenticated;
grant select, insert, update, delete on public.admin_profiles     to authenticated;
grant select, update                 on public.campaign_settings  to authenticated;
grant select                         on public.audit_logs         to authenticated;
grant select                         on public.campaign_analytics to authenticated;
grant select on public.v_employee_master, public.v_pending_employees, public.v_region_summary,
                public.v_designation_summary, public.v_size_summary to authenticated;

-- service_role keeps full access (used only by Edge Functions on the server).
grant all on all tables in schema public to service_role;
grant execute on all functions in schema public to service_role;
