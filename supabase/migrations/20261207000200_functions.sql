-- =====================================================================
-- Furoclav Celebration 2026 — 02: functions, audit triggers, RPC API
-- All public entry points are SECURITY DEFINER functions with a fixed
-- search_path. Clients never read the employee tables directly.
-- =====================================================================

-- ---------------------------------------------------------------------
-- Admin checks (SECURITY DEFINER avoids RLS recursion on admin_profiles)
-- ---------------------------------------------------------------------
create or replace function public.is_admin()
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.admin_profiles a
                 where a.user_id = auth.uid() and a.is_active);
$$;

create or replace function public.is_admin_writer()
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.admin_profiles a
                 where a.user_id = auth.uid() and a.is_active
                   and a.role in ('super_admin','admin'));
$$;

create or replace function public.is_super_admin()
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.admin_profiles a
                 where a.user_id = auth.uid() and a.is_active and a.role = 'super_admin');
$$;

create or replace function public.require_admin_writer()
returns void language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_admin_writer() then
    raise exception 'not_authorized' using errcode = '42501';
  end if;
end;
$$;

-- ---------------------------------------------------------------------
-- Generic audit trigger
-- ---------------------------------------------------------------------
create or replace function public.audit_row_change()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_actor  uuid := auth.uid();
  v_type   text := coalesce(nullif(current_setting('app.actor_type', true), ''),
                            case when auth.uid() is not null then 'admin' else 'system' end);
  v_reason text := nullif(current_setting('app.audit_reason', true), '');
  v_old    jsonb;
  v_new    jsonb;
  v_emp    uuid;
  v_action text;
begin
  if tg_op in ('UPDATE','DELETE') then v_old := to_jsonb(old); end if;
  if tg_op in ('INSERT','UPDATE') then v_new := to_jsonb(new); end if;

  if tg_op = 'UPDATE' and (v_old - 'updated_at') = (v_new - 'updated_at') then
    return new;   -- nothing meaningful changed
  end if;

  -- never write secrets into the log
  v_old := v_old - 'pin_hash';
  v_new := v_new - 'pin_hash';

  if tg_table_name = 'employees' then
    v_emp := coalesce((v_new->>'id')::uuid, (v_old->>'id')::uuid);
    v_action := case tg_op
      when 'INSERT' then 'employee_created'
      when 'DELETE' then 'employee_deleted'
      else case
        when (v_old->>'is_active')::boolean and not (v_new->>'is_active')::boolean then 'employee_deactivated'
        when not (v_old->>'is_active')::boolean and (v_new->>'is_active')::boolean then 'employee_reactivated'
        else 'employee_updated' end
      end;
  elsif tg_table_name = 'tshirt_submissions' then
    v_emp := coalesce((v_new->>'employee_id')::uuid, (v_old->>'employee_id')::uuid);
    v_action := case tg_op
      when 'INSERT' then case when v_type = 'public' then 'size_submitted' else 'size_set_by_admin' end
      when 'DELETE' then 'submission_reset'
      else case when v_type = 'public' then 'size_updated_by_employee' else 'size_corrected' end
      end;
  elsif tg_table_name = 'campaign_settings' then
    v_action := 'settings_updated';
  elsif tg_table_name = 'admin_profiles' then
    v_action := 'admin_profile_' || lower(tg_op);
  else
    v_action := tg_table_name || '_' || lower(tg_op);
  end if;

  if v_reason is not null then
    v_new := coalesce(v_new, '{}'::jsonb) || jsonb_build_object('_reason', v_reason);
  end if;

  insert into public.audit_logs (actor_id, actor_type, employee_id, action_type, old_value, new_value)
  values (v_actor, v_type, v_emp, v_action, v_old, v_new);

  return coalesce(new, old);
end;
$$;

drop trigger if exists trg_audit_employees on public.employees;
create trigger trg_audit_employees after insert or update or delete on public.employees
  for each row execute function public.audit_row_change();

drop trigger if exists trg_audit_submissions on public.tshirt_submissions;
create trigger trg_audit_submissions after insert or update or delete on public.tshirt_submissions
  for each row execute function public.audit_row_change();

drop trigger if exists trg_audit_settings on public.campaign_settings;
create trigger trg_audit_settings after update on public.campaign_settings
  for each row execute function public.audit_row_change();

drop trigger if exists trg_audit_admins on public.admin_profiles;
create trigger trg_audit_admins after insert or update or delete on public.admin_profiles
  for each row execute function public.audit_row_change();

-- ---------------------------------------------------------------------
-- Request helpers: client IP + fixed-window rate limiting
-- ---------------------------------------------------------------------
create or replace function public.request_client_ip()
returns text language plpgsql stable set search_path = '' as $$
declare
  h jsonb;
  v text;
begin
  begin
    h := nullif(current_setting('request.headers', true), '')::jsonb;
  exception when others then
    h := null;
  end;
  v := coalesce(h->>'cf-connecting-ip',
                nullif(btrim(split_part(coalesce(h->>'x-forwarded-for', ''), ',', 1)), ''),
                h->>'x-real-ip');
  return left(coalesce(nullif(btrim(v), ''), 'unknown'), 64);
end;
$$;

-- An Edge Function (service_role) may pass the real client IP; anon callers cannot.
create or replace function public.caller_ip(p_client_ip text)
returns text language sql stable set search_path = '' as $$
  select case
    when coalesce(auth.role(), '') = 'service_role' and nullif(btrim(p_client_ip), '') is not null
      then left(btrim(p_client_ip), 64)
    else public.request_client_ip()
  end;
$$;

create or replace function public.hit_rate_limit(p_bucket text, p_max integer, p_window_seconds integer)
returns boolean language plpgsql volatile security definer set search_path = '' as $$
declare
  v_start timestamptz := to_timestamp(floor(extract(epoch from now()) / p_window_seconds) * p_window_seconds);
  v_hits  integer;
begin
  insert into public.rate_limits as r (bucket, window_start, hits)
  values (left(p_bucket, 200), v_start, 1)
  on conflict (bucket, window_start) do update set hits = r.hits + 1
  returning r.hits into v_hits;

  if random() < 0.02 then
    delete from public.rate_limits where window_start < now() - interval '1 day';
  end if;
  return v_hits <= p_max;
end;
$$;

-- ---------------------------------------------------------------------
-- Registration window
-- ---------------------------------------------------------------------
create or replace function public.registration_window_status(s public.campaign_settings)
returns text language sql stable set search_path = '' as $$
  select case
    when not s.registration_open then 'registration_closed'
    when s.registration_open_date is not null and now() < s.registration_open_date then 'registration_not_open'
    when s.registration_deadline  is not null and now() > s.registration_deadline  then 'deadline_passed'
    else null
  end;
$$;

-- ---------------------------------------------------------------------
-- Employee resolution + verification (internal)
-- Returns a generic 'verification_failed' for unknown code, wrong PIN,
-- missing PIN and lock-outs alike, so codes cannot be enumerated.
-- ---------------------------------------------------------------------
create or replace function public.resolve_employee(p_code text, p_pin text, p_ip text, p_mode text)
returns table (status text, employee_id uuid, verified boolean)
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_code text := public.normalize_employee_code(p_code);
  v_pin  text := btrim(coalesce(p_pin, ''));
  v_emp  public.employees;
  v_ver  public.employee_verification;
begin
  if v_code = '' or v_code !~ '^[A-Za-z0-9._/-]{1,32}$' then
    return query select 'invalid_code'::text, null::uuid, false; return;
  end if;
  if not public.hit_rate_limit('ip:' || p_ip, 40, 600) then
    return query select 'rate_limited'::text, null::uuid, false; return;
  end if;
  if not public.hit_rate_limit('code:' || v_code, 20, 600) then
    return query select 'rate_limited'::text, null::uuid, false; return;
  end if;

  select * into v_emp from public.employees e where e.employee_code = v_code;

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
-- PUBLIC: campaign settings (safe subset)
-- ---------------------------------------------------------------------
create or replace function public.public_campaign_settings()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  s public.campaign_settings;
begin
  select * into s from public.campaign_settings limit 1;
  return jsonb_build_object(
    'campaign_title',         s.campaign_title,
    'campaign_message',       s.campaign_message,
    'tagline',                s.tagline,
    'destination',            s.destination,
    'event_start_date',       s.event_start_date,
    'event_end_date',         s.event_end_date,
    'registration_open',      s.registration_open,
    'registration_open_date', s.registration_open_date,
    'registration_deadline',  s.registration_deadline,
    'registration_status',    coalesce(public.registration_window_status(s), 'open'),
    'allow_size_update',      s.allow_size_update,
    'verification_mode',      s.verification_mode,
    'analytics_enabled',      s.analytics_enabled,
    'profile_frame_url',      s.profile_frame_url,
    'timeline_frame_url',     s.timeline_frame_url,
    'tshirt_image_url',       s.tshirt_image_url,
    'size_chart_url',         s.size_chart_url,
    'homepage_announcement',  s.homepage_announcement,
    'server_time',            now()
  );
end;
$$;

-- ---------------------------------------------------------------------
-- PUBLIC: employee lookup
-- ---------------------------------------------------------------------
create or replace function public.lookup_employee(p_code text, p_pin text default null, p_client_ip text default null)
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

  select * into r from public.resolve_employee(p_code, p_pin, public.caller_ip(p_client_ip), s.verification_mode);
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
-- PUBLIC: T-shirt size submission (race-safe via unique constraint)
-- ---------------------------------------------------------------------
create or replace function public.submit_tshirt_size(p_code text, p_size text, p_pin text default null, p_client_ip text default null)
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

  select * into r from public.resolve_employee(p_code, p_pin, v_ip, s.verification_mode);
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

  -- Already registered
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
-- PUBLIC: anonymous aggregate analytics (no personal data)
-- ---------------------------------------------------------------------
create or replace function public.track_event(p_event_type text)
returns void language plpgsql volatile security definer set search_path = '' as $$
declare
  v_enabled boolean;
begin
  if p_event_type not in ('profile_generated','timeline_generated') then
    return;
  end if;
  select analytics_enabled into v_enabled from public.campaign_settings limit 1;
  if not coalesce(v_enabled, false) then
    return;
  end if;
  if not public.hit_rate_limit('analytics:' || public.request_client_ip(), 120, 3600) then
    return;
  end if;
  insert into public.campaign_analytics as a (event_type, event_date, event_count)
  values (p_event_type, (now() at time zone 'Asia/Dhaka')::date, 1)
  on conflict (event_type, event_date) do update set event_count = a.event_count + 1;
end;
$$;

-- ---------------------------------------------------------------------
-- ADMIN: Excel import (validate → preview (dry run) → apply)
-- p_rows    : [{employee_code, full_name, designation, region_name, size?, pin?}, ...]
-- p_options : {dry_run, add_new, update_existing, deactivate_missing, overwrite_sizes}
-- Blank Size cells NEVER clear an existing registration.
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
         public.clean_text(x.r->>'designation')                             as designation,
         public.clean_text(x.r->>'region_name')                             as region_name,
         nullif(upper(regexp_replace(coalesce(x.r->>'size', ''), '\s', '', 'g')), '') as size,
         nullif(regexp_replace(coalesce(x.r->>'pin', ''), '\s', '', 'g'), '') as pin
    from jsonb_array_elements(p_rows) with ordinality as x(r, ord);

  -- Validation
  select coalesce(jsonb_agg(e order by (e->>'row')::int), '[]'::jsonb) into v_errors from (
    select jsonb_build_object('row', row_no, 'employee_code', employee_code, 'message', msg) as e
      from (
        select row_no, employee_code, 'Missing DSM/PSO Code' as msg from imp where employee_code = ''
        union all select row_no, employee_code, 'Invalid DSM/PSO Code (letters, digits, . _ / - only; max 32)' from imp
          where employee_code <> '' and employee_code !~ '^[A-Za-z0-9._/-]{1,32}$'
        union all select row_no, employee_code, 'Missing Full Name'   from imp where full_name   is null
        union all select row_no, employee_code, 'Missing Designation' from imp where designation is null
        union all select row_no, employee_code, 'Missing Region Name' from imp where region_name is null
        union all select row_no, employee_code, 'Full Name longer than 120 characters' from imp where char_length(full_name) > 120
        union all select row_no, employee_code, 'Designation/Region longer than 80 characters' from imp
          where char_length(designation) > 80 or char_length(region_name) > 80
        union all select row_no, employee_code, 'Invalid T-shirt size "' || size || '" (allowed: S, M, L, XL, XXL, XXXL)' from imp
          where size is not null and size not in ('S','M','L','XL','XXL','XXXL')
        union all select row_no, employee_code, 'Verification PIN must be 4–8 digits' from imp
          where pin is not null and pin !~ '^[0-9]{4,8}$'
        union all select i.row_no, i.employee_code, 'Duplicate DSM/PSO Code in file' from imp i
          where i.employee_code <> '' and (select count(*) from imp j where j.employee_code = i.employee_code) > 1
      ) q
     limit 1000
  ) z;

  if jsonb_array_length(v_errors) > 0 then
    return jsonb_build_object('ok', false, 'applied', false, 'errors', v_errors);
  end if;

  -- Classify
  drop table if exists pg_temp.plan;
  create temp table plan on commit drop as
  select i.*, e.id as employee_id, e.full_name as old_name, e.designation as old_designation,
         e.region_name as old_region, e.is_active as old_active, t.size as old_size,
         case
           when e.id is null then case when o_add then 'insert' else 'skip_new' end
           when (e.full_name, e.designation, e.region_name, e.is_active)
                is distinct from (i.full_name, i.designation, i.region_name, true)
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
    left join public.employees e on e.employee_code = i.employee_code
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
                                where e.is_active and not exists (select 1 from plan p where p.employee_code = e.employee_code))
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

  -- Apply (single transaction)
  perform set_config('app.actor_type', 'admin', true);
  perform set_config('app.audit_reason', 'excel_import', true);

  insert into public.employees (employee_code, full_name, designation, region_name, is_active)
  select employee_code, full_name, designation, region_name, true from plan where action = 'insert';

  update public.employees e
     set full_name = p.full_name, designation = p.designation, region_name = p.region_name, is_active = true
    from plan p
   where p.action = 'update' and e.id = p.employee_id;

  insert into public.tshirt_submissions (employee_id, size, submission_status)
  select e.id, p.size, 'admin_imported'
    from plan p join public.employees e on e.employee_code = p.employee_code
   where p.size_action = 'set' and p.action not like 'skip%'
  on conflict (employee_id) do nothing;

  update public.tshirt_submissions t
     set size = p.size, submission_status = 'admin_corrected'
    from plan p
   where p.size_action = 'overwrite' and p.action not like 'skip%' and t.employee_id = p.employee_id;

  insert into public.employee_verification as v (employee_id, pin_hash, pin_set_at, failed_attempts, locked_until)
  select e.id, extensions.crypt(p.pin, extensions.gen_salt('bf', 6)), now(), 0, null
    from plan p join public.employees e on e.employee_code = p.employee_code
   where p.pin is not null and p.action not like 'skip%'
  on conflict (employee_id) do update
     set pin_hash = excluded.pin_hash, pin_set_at = now(), failed_attempts = 0, locked_until = null;

  if o_deactivate then
    update public.employees e set is_active = false
     where e.is_active and not exists (select 1 from plan p where p.employee_code = e.employee_code);
  end if;

  insert into public.audit_logs (actor_id, actor_type, action_type, new_value)
  values (auth.uid(), 'admin', 'excel_import', v_summary || jsonb_build_object('options', p_options - 'dry_run'));

  return jsonb_build_object('ok', true, 'applied', true, 'summary', v_summary, 'changes', v_changes, 'errors', '[]'::jsonb);
end;
$$;

-- ---------------------------------------------------------------------
-- ADMIN: size correction / reset with a reason (audited)
-- ---------------------------------------------------------------------
create or replace function public.admin_set_size(p_employee_id uuid, p_size text, p_reason text default null)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare
  v_size text := upper(btrim(coalesce(p_size, '')));
  v_sub  public.tshirt_submissions;
begin
  perform public.require_admin_writer();
  if v_size not in ('S','M','L','XL','XXL','XXXL') then
    raise exception 'invalid_size' using errcode = '22023';
  end if;
  if not exists (select 1 from public.employees where id = p_employee_id) then
    raise exception 'employee_not_found' using errcode = 'P0002';
  end if;
  perform set_config('app.actor_type', 'admin', true);
  perform set_config('app.audit_reason', coalesce(public.clean_text(p_reason), 'admin correction'), true);
  insert into public.tshirt_submissions as t (employee_id, size, submission_status)
  values (p_employee_id, v_size, 'admin_corrected')
  on conflict (employee_id) do update set size = excluded.size, submission_status = 'admin_corrected'
  returning * into v_sub;
  return to_jsonb(v_sub);
end;
$$;

create or replace function public.admin_reset_submission(p_employee_id uuid, p_reason text default null)
returns boolean language plpgsql volatile security definer set search_path = '' as $$
begin
  perform public.require_admin_writer();
  perform set_config('app.actor_type', 'admin', true);
  perform set_config('app.audit_reason', coalesce(public.clean_text(p_reason), 'admin reset'), true);
  delete from public.tshirt_submissions where employee_id = p_employee_id;
  return found;
end;
$$;

-- ---------------------------------------------------------------------
-- ADMIN: verification PINs (plain PINs are returned once, only hashes stored)
-- ---------------------------------------------------------------------
create or replace function public.admin_generate_pins(p_only_missing boolean default true)
returns table (employee_code text, full_name text, designation text, region_name text, pin text)
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_count integer;
begin
  perform public.require_admin_writer();

  drop table if exists pg_temp.gen;
  create temp table gen on commit drop as
  select e.id, e.employee_code, e.full_name, e.designation, e.region_name,
         lpad(((('x' || encode(extensions.gen_random_bytes(4), 'hex'))::bit(32)::bigint % 1000000))::text, 6, '0') as pin
    from public.employees e
    left join public.employee_verification v on v.employee_id = e.id
   where e.is_active and (not p_only_missing or v.pin_hash is null);

  insert into public.employee_verification as v (employee_id, pin_hash, pin_set_at, failed_attempts, locked_until)
  select g.id, extensions.crypt(g.pin, extensions.gen_salt('bf', 6)), now(), 0, null from gen g
  on conflict (employee_id) do update
     set pin_hash = excluded.pin_hash, pin_set_at = now(), failed_attempts = 0, locked_until = null;

  get diagnostics v_count = row_count;
  insert into public.audit_logs (actor_id, actor_type, action_type, new_value)
  values (auth.uid(), 'admin', 'pins_generated', jsonb_build_object('count', v_count, 'only_missing', p_only_missing));

  return query select g.employee_code, g.full_name, g.designation, g.region_name, g.pin from gen g order by g.region_name, g.employee_code;
end;
$$;

create or replace function public.admin_set_employee_pin(p_employee_id uuid, p_pin text default null)
returns text language plpgsql volatile security definer set search_path = '' as $$
declare
  v_pin text := nullif(btrim(coalesce(p_pin, '')), '');
begin
  perform public.require_admin_writer();
  if v_pin is null then
    v_pin := lpad(((('x' || encode(extensions.gen_random_bytes(4), 'hex'))::bit(32)::bigint % 1000000))::text, 6, '0');
  elsif v_pin !~ '^[0-9]{4,8}$' then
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

create or replace function public.admin_verification_stats()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_admin() then
    raise exception 'not_authorized' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'active_employees', (select count(*) from public.employees where is_active),
    'with_pin',   (select count(*) from public.employees e join public.employee_verification v on v.employee_id = e.id
                    where e.is_active and v.pin_hash is not null),
    'locked_now', (select count(*) from public.employee_verification where locked_until > now())
  );
end;
$$;

-- Records that an admin downloaded a report (for the audit trail)
create or replace function public.admin_log_export(p_kind text, p_rows integer default null)
returns void language plpgsql volatile security definer set search_path = '' as $$
begin
  if not public.is_admin() then
    raise exception 'not_authorized' using errcode = '42501';
  end if;
  insert into public.audit_logs (actor_id, actor_type, action_type, new_value)
  values (auth.uid(), 'admin', 'excel_export', jsonb_build_object('kind', left(p_kind, 60), 'rows', p_rows));
end;
$$;
