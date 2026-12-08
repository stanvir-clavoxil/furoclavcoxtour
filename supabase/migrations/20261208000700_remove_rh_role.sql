-- =====================================================================
-- Furoclav Celebration 2026 — 07: RH role removed
-- The campaign owner removed the RH designation from the employee master.
-- Allowed designations are now PSO and DSM only:
--   * employees.designation CHECK restricted to ('PSO','DSM')
--   * public lookup/submit reject role 'RH' with 'invalid_role'
--   * Excel import rejects RH rows: 'Designation must be PSO or DSM (found "RH")'
-- The RH employee rows themselves are deleted as a separate data step
-- (with a private backup) — this migration only changes validation.
-- =====================================================================

alter table public.employees drop constraint if exists employees_designation_check;
alter table public.employees add  constraint employees_designation_check check (designation in ('PSO','DSM'));

create or replace function public.resolve_employee(p_role text, p_code text, p_pin text, p_ip text, p_mode text)
returns table (status text, employee_id uuid, verified boolean)
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_role text := upper(btrim(coalesce(p_role, '')));
  v_code text := public.normalize_employee_code(p_code);
  v_pin  text := btrim(coalesce(p_pin, ''));
  v_emp  public.employees;
  v_ver  public.employee_verification;
begin
  if v_role not in ('PSO','DSM') then
    return query select 'invalid_role'::text, null::uuid, false; return;
  end if;
  if v_code = '' or v_code !~ '^[A-Za-z0-9._/-]{1,32}$' then
    return query select 'invalid_code'::text, null::uuid, false; return;
  end if;
  if not public.hit_rate_limit('ip:' || p_ip, 40, 600) then
    return query select 'rate_limited'::text, null::uuid, false; return;
  end if;
  if not public.hit_rate_limit('code:' || v_role || ':' || v_code, 20, 600) then
    return query select 'rate_limited'::text, null::uuid, false; return;
  end if;

  select * into v_emp from public.employees e where e.designation = v_role and e.employee_code = v_code;

  if p_mode = 'pin' then
    if v_pin = '' then
      return query select 'pin_required'::text, null::uuid, false; return;
    end if;
    if v_emp.id is null then
      perform extensions.crypt(v_pin, extensions.gen_salt('bf', 6));   -- equalise timing
      return query select 'verification_failed'::text, null::uuid, false; return;
    end if;
    select * into v_ver from public.employee_verification ev where ev.employee_id = v_emp.id for update;
    if v_ver.employee_id is null or v_ver.pin_hash is null
       or (v_ver.locked_until is not null and v_ver.locked_until > now()) then
      perform extensions.crypt(v_pin, extensions.gen_salt('bf', 6));
      return query select 'verification_failed'::text, null::uuid, false; return;
    end if;
    if extensions.crypt(v_pin, v_ver.pin_hash) <> v_ver.pin_hash then
      update public.employee_verification ev
         set failed_attempts = case when ev.failed_attempts + 1 >= 5 then 0 else ev.failed_attempts + 1 end,
             locked_until    = case when ev.failed_attempts + 1 >= 5 then now() + interval '15 minutes' else ev.locked_until end
       where ev.employee_id = v_emp.id;
      return query select 'verification_failed'::text, null::uuid, false; return;
    end if;
    update public.employee_verification ev
       set failed_attempts = 0, locked_until = null
     where ev.employee_id = v_emp.id;
    if not v_emp.is_active then
      return query select 'inactive'::text, v_emp.id, true; return;
    end if;
    return query select 'ok'::text, v_emp.id, true; return;
  end if;

  -- verification_mode = 'none'
  if v_emp.id is null then
    return query select 'not_found'::text, null::uuid, false; return;
  end if;
  if not v_emp.is_active then
    return query select 'inactive'::text, v_emp.id, false; return;
  end if;
  return query select 'ok'::text, v_emp.id, false;
end;
$$;

create or replace function public.admin_import_employees(p_rows jsonb, p_options jsonb default '{}'::jsonb)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare
  o_dry        boolean := coalesce((p_options->>'dry_run')::boolean, true);
  o_add        boolean := coalesce((p_options->>'add_new')::boolean, true);
  o_update     boolean := coalesce((p_options->>'update_existing')::boolean, true);
  o_deactivate boolean := coalesce((p_options->>'deactivate_missing')::boolean, false);
  o_overwrite  boolean := coalesce((p_options->>'overwrite_sizes')::boolean, false);
  v_errors     jsonb;
  v_summary    jsonb;
  v_changes    jsonb;
begin
  perform public.require_admin_writer();

  if jsonb_typeof(p_rows) <> 'array' then
    raise exception 'invalid_payload' using errcode = '22023';
  end if;
  if jsonb_array_length(p_rows) = 0 then
    return jsonb_build_object('ok', false, 'errors', jsonb_build_array(jsonb_build_object('row', null, 'message', 'The file contains no employee rows.')));
  end if;
  if jsonb_array_length(p_rows) > 20000 then
    return jsonb_build_object('ok', false, 'errors', jsonb_build_array(jsonb_build_object('row', null, 'message', 'Too many rows (max 20,000).')));
  end if;

  drop table if exists pg_temp.imp;
  create temp table imp on commit drop as
  select coalesce((x.r->>'row')::int, x.ord::int)                         as row_no,
         public.normalize_employee_code(x.r->>'employee_code')              as employee_code,
         public.clean_text(x.r->>'full_name')                               as full_name,
         upper(public.clean_text(x.r->>'designation'))                      as designation,
         public.clean_text(x.r->>'region_name')                             as region_name,
         nullif(upper(regexp_replace(coalesce(x.r->>'size', ''), '\s', '', 'g')), '') as size,
         nullif(regexp_replace(coalesce(x.r->>'pin', ''), '\s', '', 'g'), '') as pin
    from jsonb_array_elements(p_rows) with ordinality as x(r, ord);

  select coalesce(jsonb_agg(e order by (e->>'row')::int), '[]'::jsonb) into v_errors from (
    select jsonb_build_object('row', row_no, 'employee_code', employee_code, 'message', msg) as e
      from (
        select row_no, employee_code, 'Missing DSM/PSO Code' as msg from imp where employee_code = ''
        union all select row_no, employee_code, 'Invalid DSM/PSO Code (letters, digits, . _ / - only; max 32)' from imp
          where employee_code <> '' and employee_code !~ '^[A-Za-z0-9._/-]{1,32}$'
        union all select row_no, employee_code, 'Missing Full Name'   from imp where full_name   is null
        union all select row_no, employee_code, 'Missing Designation' from imp where designation is null
        union all select row_no, employee_code, 'Designation must be PSO or DSM (found "' || designation || '")' from imp
          where designation is not null and designation not in ('PSO','DSM')
        union all select row_no, employee_code, 'Missing Region Name' from imp where region_name is null
        union all select row_no, employee_code, 'Full Name longer than 120 characters' from imp where char_length(full_name) > 120
        union all select row_no, employee_code, 'Region longer than 80 characters' from imp
          where char_length(region_name) > 80
        union all select row_no, employee_code, 'Invalid T-shirt size "' || size || '" (allowed: S, M, L, XL, XXL, XXXL)' from imp
          where size is not null and size not in ('S','M','L','XL','XXL','XXXL')
        union all select row_no, employee_code, 'Verification PIN must be 1–32 letters/digits (. _ / - allowed)' from imp
          where pin is not null and pin !~ '^[A-Za-z0-9._/-]{1,32}$'
        union all select i.row_no, i.employee_code, 'Duplicate employee records: same designation and code appear more than once in the file' from imp i
          where i.employee_code <> '' and i.designation is not null
            and (select count(*) from imp j where j.employee_code = i.employee_code and j.designation = i.designation) > 1
      ) q
     limit 1000
  ) z;

  if jsonb_array_length(v_errors) > 0 then
    return jsonb_build_object('ok', false, 'applied', false, 'errors', v_errors);
  end if;

  drop table if exists pg_temp.plan;
  create temp table plan on commit drop as
  select i.*, e.id as employee_id, e.full_name as old_name, e.designation as old_designation,
         e.region_name as old_region, e.is_active as old_active, t.size as old_size,
         case
           when e.id is null then case when o_add then 'insert' else 'skip_new' end
           when (e.full_name, e.region_name, e.is_active)
                is distinct from (i.full_name, i.region_name, true)
             then case when o_update then 'update' else 'skip_update' end
           else 'unchanged'
         end as action,
         case
           when i.size is null then 'none'
           when t.size is null then 'set'
           when t.size = i.size then 'same'
           when o_overwrite then 'overwrite'
           else 'conflict_kept'
         end as size_action
    from imp i
    left join public.employees e on e.employee_code = i.employee_code and e.designation = i.designation
    left join public.tshirt_submissions t on t.employee_id = e.id;

  select jsonb_build_object(
      'rows_in_file',       (select count(*) from plan),
      'new_employees',      (select count(*) from plan where action = 'insert'),
      'updated_employees',  (select count(*) from plan where action = 'update'),
      'unchanged',          (select count(*) from plan where action = 'unchanged'),
      'skipped',            (select count(*) from plan where action like 'skip%'),
      'sizes_to_set',       (select count(*) from plan where size_action = 'set' and action not like 'skip%'),
      'sizes_overwritten',  (select count(*) from plan where size_action = 'overwrite' and action not like 'skip%'),
      'size_conflicts_kept',(select count(*) from plan where size_action = 'conflict_kept'),
      'pins_to_set',        (select count(*) from plan where pin is not null and action not like 'skip%'),
      'to_deactivate',      case when o_deactivate then
                              (select count(*) from public.employees e
                                where e.is_active and not exists (select 1 from plan p where p.employee_code = e.employee_code and p.designation = e.designation))
                            else 0 end,
      'preserved_existing_sizes', (select count(*) from plan where size is null and old_size is not null)
    ) into v_summary;

  select coalesce(jsonb_agg(c order by (c->>'row')::int), '[]'::jsonb) into v_changes from (
    select jsonb_build_object('row', row_no, 'employee_code', employee_code, 'action', action,
             'size_action', size_action, 'full_name', full_name, 'old_full_name', old_name,
             'designation', designation, 'old_designation', old_designation,
             'region_name', region_name, 'old_region_name', old_region,
             'size', size, 'old_size', old_size) as c
      from plan
     where action not in ('unchanged') or size_action in ('set','overwrite','conflict_kept')
     order by row_no
     limit 500
  ) z;

  if o_dry then
    return jsonb_build_object('ok', true, 'applied', false, 'summary', v_summary, 'changes', v_changes, 'errors', '[]'::jsonb);
  end if;

  perform set_config('app.actor_type', 'admin', true);
  perform set_config('app.audit_reason', 'excel_import', true);

  insert into public.employees (employee_code, full_name, designation, region_name, is_active)
  select employee_code, full_name, designation, region_name, true from plan where action = 'insert';

  update public.employees e
     set full_name = p.full_name, region_name = p.region_name, is_active = true
    from plan p
   where p.action = 'update' and e.id = p.employee_id;

  insert into public.tshirt_submissions (employee_id, size, submission_status)
  select e.id, p.size, 'admin_imported'
    from plan p join public.employees e on e.employee_code = p.employee_code and e.designation = p.designation
   where p.size_action = 'set' and p.action not like 'skip%'
  on conflict (employee_id) do nothing;

  update public.tshirt_submissions t
     set size = p.size, submission_status = 'admin_corrected'
    from plan p
   where p.size_action = 'overwrite' and p.action not like 'skip%' and t.employee_id = p.employee_id;

  insert into public.employee_verification as v (employee_id, pin_hash, pin_set_at, failed_attempts, locked_until)
  select e.id, extensions.crypt(p.pin, extensions.gen_salt('bf', 6)), now(), 0, null
    from plan p join public.employees e on e.employee_code = p.employee_code and e.designation = p.designation
   where p.pin is not null and p.action not like 'skip%'
  on conflict (employee_id) do update
     set pin_hash = excluded.pin_hash, pin_set_at = now(), failed_attempts = 0, locked_until = null;

  if o_deactivate then
    update public.employees e set is_active = false
     where e.is_active and not exists (select 1 from plan p where p.employee_code = e.employee_code and p.designation = e.designation);
  end if;

  insert into public.audit_logs (actor_id, actor_type, action_type, new_value)
  values (auth.uid(), 'admin', 'excel_import', v_summary || jsonb_build_object('options', p_options - 'dry_run'));

  return jsonb_build_object('ok', true, 'applied', true, 'summary', v_summary, 'changes', v_changes, 'errors', '[]'::jsonb);
end;
$$;
