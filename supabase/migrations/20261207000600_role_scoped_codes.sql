-- =====================================================================
-- Furoclav Celebration 2026 — 06: codes are unique PER ROLE
-- The master list has codes that repeat across designations (e.g. PSO 47 and
-- RH 47 are different people). Identity is therefore (designation, code):
--   * designation is constrained to PSO / DSM / RH and stored uppercase
--   * unique (designation, employee_code) replaces unique (employee_code)
--   * lookup_employee / submit_tshirt_size take the role first
--   * the Excel import validates duplicates by role + code
--   * PINs may be letters/digits (so a PIN can equal the territory code)
-- Safe on a database that already holds employees as long as designations
-- are PSO/DSM/RH (the check fails loudly otherwise).
-- =====================================================================

-- ---------------------------------------------------------------------
-- Table: designation normalisation + constraint, role-scoped uniqueness
-- ---------------------------------------------------------------------
create or replace function public.employees_normalize()
returns trigger language plpgsql set search_path = '' as $$
begin
  new.employee_code := public.normalize_employee_code(new.employee_code);
  new.full_name     := public.clean_text(new.full_name);
  new.designation   := upper(public.clean_text(new.designation));
  new.region_name   := public.clean_text(new.region_name);
  return new;
end;
$$;

update public.employees set designation = upper(btrim(designation)) where designation <> upper(btrim(designation));

alter table public.employees drop constraint if exists employees_employee_code_key;
alter table public.employees drop constraint if exists employees_designation_check;
alter table public.employees add  constraint employees_designation_check check (designation in ('PSO','DSM','RH'));
alter table public.employees drop constraint if exists employees_designation_code_key;
alter table public.employees add  constraint employees_designation_code_key unique (designation, employee_code);

-- ---------------------------------------------------------------------
-- Internal: resolve + verify (role-scoped). Generic 'verification_failed'
-- for unknown role/code, wrong PIN, missing PIN and lock-outs alike.
-- ---------------------------------------------------------------------
drop function if exists public.resolve_employee(text, text, text, text);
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
  if v_role not in ('PSO','DSM','RH') then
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

-- ---------------------------------------------------------------------
-- PUBLIC: employee lookup (role + code [+ PIN])
-- ---------------------------------------------------------------------
drop function if exists public.lookup_employee(text, text, text);
create or replace function public.lookup_employee(p_role text, p_code text, p_pin text default null, p_client_ip text default null)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare
  s      public.campaign_settings;
  r      record;
  v_emp  public.employees;
  v_sub  public.tshirt_submissions;
  v_win  text;
begin
  select * into s from public.campaign_settings limit 1;
  v_win := public.registration_window_status(s);
  if v_win is not null then
    return jsonb_build_object('status', v_win);
  end if;

  select * into r from public.resolve_employee(p_role, p_code, p_pin, public.caller_ip(p_client_ip), s.verification_mode);
  if r.status <> 'ok' then
    return jsonb_build_object('status', r.status);
  end if;

  select * into v_emp from public.employees e where e.id = r.employee_id;
  select * into v_sub from public.tshirt_submissions t where t.employee_id = r.employee_id;

  return jsonb_build_object(
    'status', 'ok',
    'verified', r.verified,
    'employee', jsonb_build_object(
      'employee_code', v_emp.employee_code,
      'full_name',     v_emp.full_name,
      'designation',   v_emp.designation,
      'region_name',   v_emp.region_name),
    'already_submitted', v_sub.id is not null,
    'submitted_size',    case when r.verified then v_sub.size end,
    'submitted_at',      case when r.verified then v_sub.submitted_at end,
    'can_update',        (v_sub.id is not null and s.allow_size_update and r.verified)
  );
end;
$$;

-- ---------------------------------------------------------------------
-- PUBLIC: T-shirt size submission (role + code [+ PIN] + size)
-- ---------------------------------------------------------------------
drop function if exists public.submit_tshirt_size(text, text, text, text);
create or replace function public.submit_tshirt_size(p_role text, p_code text, p_size text, p_pin text default null, p_client_ip text default null)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare
  s       public.campaign_settings;
  r       record;
  v_size  text := upper(btrim(coalesce(p_size, '')));
  v_ip    text := public.caller_ip(p_client_ip);
  v_win   text;
  v_emp   public.employees;
  v_sub   public.tshirt_submissions;
  v_old   public.tshirt_submissions;
  v_emp_json jsonb;
begin
  if v_size = '' then
    return jsonb_build_object('status', 'size_required');
  end if;
  if v_size not in ('S','M','L','XL','XXL','XXXL') then
    return jsonb_build_object('status', 'invalid_size');
  end if;

  select * into s from public.campaign_settings limit 1;
  v_win := public.registration_window_status(s);
  if v_win is not null then
    return jsonb_build_object('status', v_win);
  end if;

  if not public.hit_rate_limit('submit:' || v_ip, 20, 600) then
    return jsonb_build_object('status', 'rate_limited');
  end if;

  select * into r from public.resolve_employee(p_role, p_code, p_pin, v_ip, s.verification_mode);
  if r.status <> 'ok' then
    return jsonb_build_object('status', r.status);
  end if;

  select * into v_emp from public.employees e where e.id = r.employee_id;
  v_emp_json := jsonb_build_object(
    'employee_code', v_emp.employee_code, 'full_name', v_emp.full_name,
    'designation', v_emp.designation, 'region_name', v_emp.region_name);

  perform set_config('app.actor_type', 'public', true);

  insert into public.tshirt_submissions (employee_id, size, submission_status)
  values (v_emp.id, v_size, 'submitted')
  on conflict (employee_id) do nothing
  returning * into v_sub;

  if v_sub.id is not null then
    return jsonb_build_object('status', 'ok', 'employee', v_emp_json,
                              'size', v_sub.size, 'submitted_at', v_sub.submitted_at);
  end if;

  select * into v_old from public.tshirt_submissions t where t.employee_id = v_emp.id for update;

  if s.allow_size_update and r.verified then
    if v_old.size = v_size then
      return jsonb_build_object('status', 'ok', 'unchanged', true, 'employee', v_emp_json,
                                'size', v_old.size, 'submitted_at', v_old.submitted_at);
    end if;
    update public.tshirt_submissions t
       set size = v_size, submission_status = 'employee_updated'
     where t.id = v_old.id
     returning * into v_sub;
    return jsonb_build_object('status', 'updated', 'employee', v_emp_json,
                              'size', v_sub.size, 'previous_size', v_old.size,
                              'submitted_at', v_sub.submitted_at, 'updated_at', v_sub.updated_at);
  end if;

  return jsonb_build_object('status', 'duplicate', 'employee', v_emp_json,
                            'submitted_size', case when r.verified then v_old.size end);
end;
$$;

-- ---------------------------------------------------------------------
-- ADMIN: Excel import — identity is (designation, code)
-- ---------------------------------------------------------------------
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
        union all select row_no, employee_code, 'Designation must be PSO, DSM or RH (found "' || designation || '")' from imp
          where designation is not null and designation not in ('PSO','DSM','RH')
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

-- ---------------------------------------------------------------------
-- ADMIN: PINs. Manual PINs may now be letters/digits (1–32).
-- ---------------------------------------------------------------------
create or replace function public.admin_set_employee_pin(p_employee_id uuid, p_pin text default null)
returns text language plpgsql volatile security definer set search_path = '' as $$
declare
  v_pin text := nullif(btrim(coalesce(p_pin, '')), '');
begin
  perform public.require_admin_writer();
  if v_pin is null then
    v_pin := lpad(((('x' || encode(extensions.gen_random_bytes(4), 'hex'))::bit(32)::bigint % 1000000))::text, 6, '0');
  elsif v_pin !~ '^[A-Za-z0-9._/-]{1,32}$' then
    raise exception 'invalid_pin' using errcode = '22023';
  end if;
  if not exists (select 1 from public.employees where id = p_employee_id) then
    raise exception 'employee_not_found' using errcode = 'P0002';
  end if;
  insert into public.employee_verification as v (employee_id, pin_hash, pin_set_at, failed_attempts, locked_until)
  values (p_employee_id, extensions.crypt(v_pin, extensions.gen_salt('bf', 6)), now(), 0, null)
  on conflict (employee_id) do update
     set pin_hash = excluded.pin_hash, pin_set_at = now(), failed_attempts = 0, locked_until = null;
  insert into public.audit_logs (actor_id, actor_type, employee_id, action_type, new_value)
  values (auth.uid(), 'admin', p_employee_id, 'pin_set', jsonb_build_object('pin_set', true));
  return v_pin;
end;
$$;

-- Sets every active employee's PIN to their own territory code (hashed, like any PIN).
-- Weak by design — chosen by the campaign owner for convenience. Returns how many PINs were set.
create or replace function public.admin_set_pins_to_code(p_only_missing boolean default false)
returns integer language plpgsql volatile security definer set search_path = '' as $$
declare
  v_count integer;
begin
  perform public.require_admin_writer();
  insert into public.employee_verification as v (employee_id, pin_hash, pin_set_at, failed_attempts, locked_until)
  select e.id, extensions.crypt(e.employee_code, extensions.gen_salt('bf', 6)), now(), 0, null
    from public.employees e
    left join public.employee_verification ev on ev.employee_id = e.id
   where e.is_active and (not p_only_missing or ev.pin_hash is null)
  on conflict (employee_id) do update
     set pin_hash = excluded.pin_hash, pin_set_at = now(), failed_attempts = 0, locked_until = null;
  get diagnostics v_count = row_count;
  insert into public.audit_logs (actor_id, actor_type, action_type, new_value)
  values (auth.uid(), 'admin', 'pins_set_to_code', jsonb_build_object('count', v_count, 'only_missing', p_only_missing));
  return v_count;
end;
$$;

-- ---------------------------------------------------------------------
-- Privileges for the changed signatures (same least-privilege model as 03)
-- ---------------------------------------------------------------------
revoke all on all functions in schema public from public, anon, authenticated;

grant execute on function public.public_campaign_settings()                                 to anon, authenticated;
grant execute on function public.lookup_employee(text, text, text, text)                    to anon, authenticated;
grant execute on function public.submit_tshirt_size(text, text, text, text, text)           to anon, authenticated;
grant execute on function public.track_event(text)                                          to anon, authenticated;

grant execute on function public.normalize_employee_code(text) to authenticated;
grant execute on function public.clean_text(text)              to authenticated;

grant execute on function public.is_admin()                                    to authenticated;
grant execute on function public.is_admin_writer()                             to authenticated;
grant execute on function public.is_super_admin()                              to authenticated;
grant execute on function public.admin_import_employees(jsonb, jsonb)          to authenticated;
grant execute on function public.admin_set_size(uuid, text, text)              to authenticated;
grant execute on function public.admin_reset_submission(uuid, text)            to authenticated;
grant execute on function public.admin_generate_pins(boolean)                  to authenticated;
grant execute on function public.admin_set_employee_pin(uuid, text)            to authenticated;
grant execute on function public.admin_set_pins_to_code(boolean)               to authenticated;
grant execute on function public.admin_verification_stats()                    to authenticated;
grant execute on function public.admin_log_export(text, integer)               to authenticated;

grant execute on all functions in schema public to service_role;
