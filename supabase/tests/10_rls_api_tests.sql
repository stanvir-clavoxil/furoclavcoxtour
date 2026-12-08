-- LOCAL TESTS for schema, RLS and RPCs. Uses ONLY synthetic test records.
-- Run with: bash supabase/tests/run_local_tests.sh
\set ON_ERROR_STOP 1
\set QUIET 1
set client_min_messages = notice;

-- ---------- fixtures (as postgres) ----------
insert into auth.users (id, email) values
  ('11111111-1111-1111-1111-111111111111', 'super@test.invalid'),
  ('22222222-2222-2222-2222-222222222222', 'admin@test.invalid'),
  ('33333333-3333-3333-3333-333333333333', 'viewer@test.invalid'),
  ('44444444-4444-4444-4444-444444444444', 'random@test.invalid');
insert into public.admin_profiles (user_id, email, full_name, role) values
  ('11111111-1111-1111-1111-111111111111', 'super@test.invalid', 'Test Super', 'super_admin'),
  ('22222222-2222-2222-2222-222222222222', 'admin@test.invalid', 'Test Admin', 'campaign_admin'),
  ('33333333-3333-3333-3333-333333333333', 'viewer@test.invalid', 'Test Viewer', 'viewer');

create or replace function public.t_ok(name text) returns void language plpgsql as $$
begin raise notice 'PASS: %', name; end $$;
grant execute on function public.t_ok(text) to anon, authenticated, service_role;

-- ======================= ANONYMOUS VISITOR =======================
set role anon;
select set_config('request.jwt.claims', '{"role":"anon"}', false);
select set_config('request.headers', '{"x-forwarded-for":"10.0.0.1"}', false);

do $$
declare t text; ok boolean;
begin
  foreach t in array array['employees','tshirt_submissions','admin_profiles','campaign_settings','audit_logs',
                           'campaign_analytics','employee_verification','rate_limits','v_employee_master',
                           'v_pending_employees','v_region_summary','v_designation_summary','v_size_summary'] loop
    ok := false;
    begin execute format('select count(*) from public.%I', t);
    exception when insufficient_privilege then ok := true; end;
    assert ok, 'anon could read ' || t;
  end loop;
  perform public.t_ok('anon cannot SELECT any table or view (13 objects)');

  ok := false;
  begin insert into public.employees (employee_code, full_name, designation, region_name) values ('X1','x','PSO','R');
  exception when insufficient_privilege then ok := true; end;
  assert ok, 'anon insert employees';
  ok := false;
  begin update public.tshirt_submissions set size = 'S';
  exception when insufficient_privilege then ok := true; end;
  assert ok, 'anon update submissions';
  ok := false;
  begin delete from public.tshirt_submissions;
  exception when insufficient_privilege then ok := true; end;
  assert ok, 'anon delete submissions';
  perform public.t_ok('anon cannot INSERT/UPDATE/DELETE');

  foreach t in array array['admin_import_employees(''[]''::jsonb, ''{}''::jsonb)','admin_set_size(gen_random_uuid(), ''M'', null)',
                           'admin_reset_submission(gen_random_uuid(), null)','admin_generate_pins(true)',
                           'admin_verification_stats()','admin_log_export(''x'', 1)',
                           'resolve_employee(''PSO'',''1'',''1'',''ip'',''none'')','hit_rate_limit(''x'',1,1)'] loop
    ok := false;
    begin execute 'select public.' || t;
    exception when insufficient_privilege then ok := true; end;
    assert ok, 'anon could call ' || t;
  end loop;
  perform public.t_ok('anon cannot call admin or internal functions (8)');

  assert (public.public_campaign_settings()->>'verification_mode') = 'pin', 'default verification should be pin';
  assert (public.public_campaign_settings()->>'registration_status') = 'open';
  perform public.t_ok('anon reads safe public settings; default verification_mode = pin');
end $$;

-- ======================= SIGNED-IN NON-ADMIN =======================
reset role;
set role authenticated;
select set_config('request.jwt.claims', '{"role":"authenticated","sub":"44444444-4444-4444-4444-444444444444"}', false);
do $$
declare n int; ok boolean := false;
begin
  select count(*) into n from public.employees; assert n = 0;
  select count(*) into n from public.campaign_settings; assert n = 0;
  begin perform public.admin_import_employees('[{"employee_code":"1","full_name":"a","designation":"PSO","region_name":"R"}]', '{"dry_run":false}');
  exception when insufficient_privilege then ok := true; end;
  assert ok, 'non-admin import';
  ok := false;
  begin insert into public.employees (employee_code, full_name, designation, region_name) values ('X1','x','PSO','R');
  exception when insufficient_privilege then ok := true; end;
  assert ok, 'non-admin insert';
  ok := false;
  begin insert into public.admin_profiles (user_id, role) values ('44444444-4444-4444-4444-444444444444', 'super_admin');
  exception when insufficient_privilege then ok := true; end;
  assert ok, 'self-promotion to admin';
  perform public.t_ok('signed-in non-admin sees nothing, cannot import, cannot self-promote');
end $$;

-- ======================= ADMIN: IMPORT =======================
reset role;
set role authenticated;
select set_config('request.jwt.claims', '{"role":"authenticated","sub":"22222222-2222-2222-2222-222222222222"}', false);
do $$
declare r jsonb;
begin
  -- validation failures
  r := public.admin_import_employees('[
    {"row":2,"employee_code":"00123","full_name":"Test One","designation":"PSO","region_name":"Test Region A"},
    {"row":3,"employee_code":"00123","full_name":"Test Dup","designation":"PSO","region_name":"Test Region A"},
    {"row":4,"employee_code":"T9","full_name":"","designation":"PSO","region_name":"Test Region A"},
    {"row":5,"employee_code":"T10","full_name":"Test Ten","designation":"PSO","region_name":"Test Region A","size":"XS"},
    {"row":6,"employee_code":"T11","full_name":"Test 11","designation":"PSO","region_name":"Test Region A","pin":"12!"},
    {"row":7,"employee_code":"bad code!","full_name":"Bad","designation":"PSO","region_name":"Test Region A"}
  ]'::jsonb, '{"dry_run":true}');
  assert (r->>'ok')::boolean = false;
  assert jsonb_array_length(r->'errors') = 6, 'expected 6 errors, got ' || (r->'errors')::text;
  assert exists (select 1 from jsonb_array_elements(r->'errors') e where e->>'message' like 'Duplicate%');
  assert exists (select 1 from jsonb_array_elements(r->'errors') e where e->>'message' like 'Invalid T-shirt size%');
  assert exists (select 1 from jsonb_array_elements(r->'errors') e where e->>'message' like 'Missing Full Name%');
  assert exists (select 1 from jsonb_array_elements(r->'errors') e where e->>'message' like 'Verification PIN%');
  assert exists (select 1 from jsonb_array_elements(r->'errors') e where e->>'message' like 'Invalid DSM/PSO Code%');
  assert (select count(*) from public.employees) = 0;
  perform public.t_ok('import validation: duplicates, missing name, invalid size, invalid PIN, invalid code — nothing saved');

end $$;

create temp table t_rows as select '[
    {"employee_code":" 00 123 ","full_name":"  Test   One ","designation":"PSO","region_name":"Test Region A","pin":"1111"},
    {"employee_code":"AB-77","full_name":"Test Two","designation":"DSM","region_name":"Test Region A","pin":"2222"},
    {"employee_code":"PSO0003","full_name":"Test Three","designation":"PSO","region_name":"Test Region B","pin":"3333"},
    {"employee_code":"PSO0004","full_name":"Test Four","designation":"PSO","region_name":"Test Region B","pin":"4444"},
    {"employee_code":"PSO0005","full_name":"Test Five","designation":"PSO","region_name":"Test Region B","pin":"5555"},
    {"employee_code":"PSO0006","full_name":"Test Six","designation":"PSO","region_name":"Test Region C","pin":"6666"},
    {"employee_code":"PSO0007","full_name":"Test Seven","designation":"PSO","region_name":"Test Region C","pin":"7777"},
    {"employee_code":"PSO0008","full_name":"Test Eight","designation":"DSM","region_name":"Test Region C","pin":"8888","size":"L"},
    {"employee_code":"PSO0009","full_name":"Test Nine","designation":"PSO","region_name":"Test Region C"},
    {"employee_code":"RACE01","full_name":"Test Race","designation":"PSO","region_name":"Test Region C","pin":"9999"},
    {"employee_code":"k1","full_name":"Test Lower","designation":"DSM","region_name":"Test Region C","pin":"1212"},
    {"employee_code":"K1","full_name":"Test Upper","designation":"DSM","region_name":"Test Region C","pin":"3434"}
  ]'::jsonb as rows;

do $$
declare r jsonb; v_rows jsonb := (select rows from t_rows);
begin
  r := public.admin_import_employees(v_rows, '{"dry_run":true}');
  assert (r->>'ok')::boolean and not (r->>'applied')::boolean;
  assert (r->'summary'->>'new_employees')::int = 12, r::text;
  assert (r->'summary'->>'sizes_to_set')::int = 1;
  assert (select count(*) from public.employees) = 0, 'dry run must not write';
  perform public.t_ok('import dry-run previews 12 new employees and writes nothing');

  r := public.admin_import_employees(v_rows, '{"dry_run":false}');
  assert (r->>'applied')::boolean;
  assert (select count(*) from public.employees) = 12;
  assert exists (select 1 from public.employees where employee_code = '00123' and full_name = 'Test One'), 'leading zeros/space cleanup';
  assert exists (select 1 from public.employees where employee_code = 'AB-77');
  assert (select size from public.v_employee_master where employee_code = 'PSO0008') = 'L';
  assert (select count(*) from public.audit_logs where action_type = 'excel_import') = 1;
  assert not exists (select 1 from public.audit_logs where old_value ? 'pin_hash' or new_value ? 'pin_hash');
  perform public.t_ok('import applied: codes kept as text with leading zeros, spaces removed, size from file saved, audit written, no PIN hashes in audit');
end $$;

-- ======================= PUBLIC: LOOKUP (PIN MODE) =======================
reset role;
set role anon;
select set_config('request.jwt.claims', '{"role":"anon"}', false);
select set_config('request.headers', '{"x-forwarded-for":"10.0.0.2"}', false);
do $$
declare r jsonb;
begin
  r := public.lookup_employee('PSO', '00123', null);
  assert r->>'status' = 'pin_required', r::text;
  r := public.lookup_employee('PSO', '00123', '0000');
  assert r->>'status' = 'verification_failed', r::text;
  r := public.lookup_employee('PSO', '99999', '1111');
  assert r->>'status' = 'verification_failed', 'unknown code must look identical to wrong PIN';
  r := public.lookup_employee('PSO', 'PSO0009', '1234');
  assert r->>'status' = 'verification_failed', 'employee without PIN';
  r := public.lookup_employee('PSO', ' 001 23 ', '1111');
  assert r->>'status' = 'ok', r::text;
  assert r->'employee'->>'full_name' = 'Test One';
  assert r->'employee'->>'employee_code' = '00123';
  assert not (r->>'already_submitted')::boolean;
  assert not (r ? 'id') and not ((r->'employee') ? 'id'), 'internal ids must not leak';
  r := public.lookup_employee('PSO', '123', '1111');
  assert r->>'status' = 'verification_failed', 'leading zeros must matter (123 <> 00123)';
  r := public.lookup_employee('DSM', 'ab-77', '2222');
  assert r->>'status' = 'verification_failed', 'exact (case-sensitive) matching';
  r := public.lookup_employee('DSM', 'k1', '1212');
  assert r->'employee'->>'full_name' = 'Test Lower';
  r := public.lookup_employee('DSM', 'K1', '3434');
  assert r->'employee'->>'full_name' = 'Test Upper';
  r := public.lookup_employee('DSM', 'PSO0008', '8888');
  assert (r->>'already_submitted')::boolean and r->>'submitted_size' = 'L', 'verified user sees own size';
  r := public.lookup_employee('PSO', '<script>', '1');
  assert r->>'status' = 'invalid_code';
  perform public.t_ok('PIN mode lookup: pin_required; same generic failure for wrong PIN / unknown code / no PIN (no enumeration); leading zeros; exact case; alphanumeric; own size only after PIN; invalid code rejected; no internal ids leaked');
end $$;

do $$
declare r jsonb; i int;
begin
  for i in 1..5 loop
    r := public.lookup_employee('PSO', 'PSO0003', '0000');
  end loop;
  r := public.lookup_employee('PSO', 'PSO0003', '3333');
  assert r->>'status' = 'verification_failed', 'account should be locked after 5 wrong PINs: ' || r::text;
  perform public.t_ok('5 wrong PINs lock that code for 15 minutes (even the correct PIN is refused while locked)');
end $$;

-- ======================= PUBLIC: SUBMISSION (PIN MODE) =======================
select set_config('request.headers', '{"x-forwarded-for":"10.0.0.3"}', false);
do $$
declare r jsonb;
begin
  r := public.submit_tshirt_size('PSO', '00123', null, '1111');   assert r->>'status' = 'size_required', r::text;
  r := public.submit_tshirt_size('PSO', '00123', 'XS', '1111');   assert r->>'status' = 'invalid_size';
  r := public.submit_tshirt_size('PSO', '00123', 'M', '0000');    assert r->>'status' = 'verification_failed';
  r := public.submit_tshirt_size('PSO', '00123', 's', '1111');    assert r->>'status' = 'ok', r::text;
  assert r->>'size' = 'S' and r->'employee'->>'full_name' = 'Test One' and r->'employee'->>'region_name' = 'Test Region A';
  r := public.submit_tshirt_size('DSM', 'AB-77', 'M', '2222');    assert r->>'status' = 'ok';
  r := public.submit_tshirt_size('PSO', 'PSO0004', 'L', '4444');  assert r->>'status' = 'ok';
  r := public.submit_tshirt_size('PSO', 'PSO0005', 'XL', '5555'); assert r->>'status' = 'ok';
  r := public.submit_tshirt_size('PSO', 'PSO0006', 'XXL', '6666');assert r->>'status' = 'ok';
  r := public.submit_tshirt_size('PSO', 'PSO0007', 'XXXL','7777');assert r->>'status' = 'ok';
  perform public.t_ok('submission: size required, invalid size rejected, wrong PIN rejected, all six sizes S..XXXL saved');

  r := public.submit_tshirt_size('PSO', '00123', 'XL', '1111');
  assert r->>'status' = 'duplicate' and r->>'submitted_size' = 'S', r::text;
  perform public.t_ok('duplicate submission refused (allow_size_update = false); previous size shown only after PIN');
end $$;

-- ======================= DB-LEVEL CONSTRAINTS =======================
reset role;
do $$
declare ok boolean := false; v uuid;
begin
  select id into v from public.employees where employee_code = '00123';
  begin insert into public.tshirt_submissions (employee_id, size) values (v, 'M');
  exception when unique_violation then ok := true; end;
  assert ok, 'unique employee_id';
  ok := false;
  begin insert into public.tshirt_submissions (employee_id, size) select id, 'XS' from public.employees where employee_code = 'PSO0009';
  exception when check_violation then ok := true; end;
  assert ok, 'size check';
  ok := false;
  begin insert into public.employees (employee_code, full_name, designation, region_name) values ('00123', 'Dup', 'PSO', 'R');
  exception when unique_violation then ok := true; end;
  assert ok, 'unique (designation, employee_code)';
  perform public.t_ok('DB constraints: unique employee_id on submissions, size CHECK, unique (designation, code)');
end $$;

-- ======================= ADMIN: corrections, settings, re-import =======================
set role authenticated;
select set_config('request.jwt.claims', '{"role":"authenticated","sub":"22222222-2222-2222-2222-222222222222"}', false);
do $$
declare r jsonb; v uuid; n int;
begin
  select id into v from public.employees where employee_code = '00123';
  r := public.admin_set_size(v, 'XL', 'Employee called HR');
  assert r->>'size' = 'XL' and r->>'submission_status' = 'admin_corrected';
  assert exists (select 1 from public.audit_logs where employee_id = v and action_type = 'size_corrected'
                 and actor_id = '22222222-2222-2222-2222-222222222222' and new_value->>'_reason' = 'Employee called HR'
                 and old_value->>'size' = 'S' and new_value->>'size' = 'XL');
  assert exists (select 1 from public.audit_logs where employee_id = v and action_type = 'size_submitted' and actor_type = 'public' and actor_id is null);
  perform public.t_ok('admin correction saved with reason; audit shows public submission (actor null) and admin correction old→new');

  assert public.admin_reset_submission((select id from public.employees where employee_code = 'PSO0007'), 'wrong size');
  assert not exists (select 1 from public.tshirt_submissions t join public.employees e on e.id = t.employee_id where e.employee_code = 'PSO0007');
  assert exists (select 1 from public.audit_logs where action_type = 'submission_reset');
  perform public.t_ok('admin reset submission + audit');

  update public.employees set full_name = 'Test Two Corrected' where employee_code = 'AB-77';
  get diagnostics n = row_count; assert n = 1;
  assert exists (select 1 from public.audit_logs where action_type = 'employee_updated' and new_value->>'full_name' = 'Test Two Corrected');
  update public.employees set is_active = false where employee_code = 'PSO0009';
  assert exists (select 1 from public.audit_logs where action_type = 'employee_deactivated');
  perform public.t_ok('admin edits employee info and deactivates employee (audited)');

  -- views
  assert (select total_quantity from public.v_size_summary where size = 'S') = 0;
  assert (select total_quantity from public.v_size_summary where size = 'XL') = 2;   -- 00123 corrected + PSO0005
  assert (select sum(total_quantity) from public.v_size_summary) = 6;
  assert (select count(*) from public.v_pending_employees) = 5, (select count(*) from public.v_pending_employees)::text; -- 0003,0007,RACE01,k1,K1 (0009 inactive)
  assert (select submitted from public.v_region_summary where region_name = 'Test Region A') = 2;
  assert (select completion_pct from public.v_region_summary where region_name = 'Test Region B') = 66.7;
  assert (select total_employees from public.v_designation_summary where designation = 'DSM') = 4;
  perform public.t_ok('views: size summary, pending list, region completion %, designation totals are correct (inactive excluded)');

  -- re-import: blank size must NOT clear; different size kept unless overwrite; deactivate missing
  r := public.admin_import_employees('[
    {"employee_code":"00123","full_name":"Test One","designation":"PSO","region_name":"Test Region A"},
    {"employee_code":"AB-77","full_name":"Test Two Corrected","designation":"DSM","region_name":"Test Region A","size":"XXL"},
    {"employee_code":"NEW01","full_name":"Test New","designation":"PSO","region_name":"Test Region D"}
  ]', '{"dry_run":false,"deactivate_missing":false}');
  assert (r->'summary'->>'preserved_existing_sizes')::int = 1, r::text;
  assert (r->'summary'->>'size_conflicts_kept')::int = 1;
  assert (select size from public.v_employee_master where employee_code = '00123') = 'XL';
  assert (select size from public.v_employee_master where employee_code = 'AB-77') = 'M';
  assert exists (select 1 from public.employees where employee_code = 'NEW01');
  r := public.admin_import_employees('[
    {"employee_code":"AB-77","full_name":"Test Two Corrected","designation":"DSM","region_name":"Test Region A","size":"XXL"}
  ]', '{"dry_run":true,"overwrite_sizes":true,"deactivate_missing":true}');
  assert (r->'summary'->>'sizes_overwritten')::int = 1 and (r->'summary'->>'to_deactivate')::int = 11, r::text;
  assert (select size from public.v_employee_master where employee_code = 'AB-77') = 'M', 'dry run untouched';
  perform public.t_ok('re-import: blank Size never clears a saved size; conflicting size kept unless overwrite chosen; new employee added; deactivate-missing previewed');

  -- PINs
  select count(*) into n from public.admin_generate_pins(true);
  assert n = 1, 'only NEW01 lacked a PIN among active employees: ' || n;   -- PSO0009 inactive
  assert (public.admin_verification_stats()->>'with_pin')::int = 12;
  perform public.t_ok('generate PINs only for active employees without one; stats correct');
end $$;

-- viewer: read-only
set role authenticated;
select set_config('request.jwt.claims', '{"role":"authenticated","sub":"33333333-3333-3333-3333-333333333333"}', false);
do $$
declare n int; ok boolean := false;
begin
  select count(*) into n from public.employees; assert n = 13;
  update public.employees set full_name = 'hack' where employee_code = '00123';
  get diagnostics n = row_count; assert n = 0, 'viewer must not update';
  begin perform public.admin_set_size((select id from public.employees where employee_code = '00123'), 'S', null);
  exception when insufficient_privilege then ok := true; end;
  assert ok;
  update public.campaign_settings set registration_open = false;
  get diagnostics n = row_count; assert n = 0;
  perform public.t_ok('viewer role: read-only (cannot edit employees, sizes or settings)');
end $$;

-- ======================= SETTINGS: closed / deadline / not-open / updates / no-PIN mode =======================
set role authenticated;
select set_config('request.jwt.claims', '{"role":"authenticated","sub":"22222222-2222-2222-2222-222222222222"}', false);
update public.campaign_settings set registration_open = false;
set role anon;
select set_config('request.jwt.claims', '{"role":"anon"}', false);
select set_config('request.headers', '{"x-forwarded-for":"10.0.0.4"}', false);
do $$ begin
  assert public.submit_tshirt_size('PSO', 'PSO0003', 'M', '3333')->>'status' = 'registration_closed';
  assert public.lookup_employee('PSO', 'PSO0003', '3333')->>'status' = 'registration_closed';
  assert public.public_campaign_settings()->>'registration_status' = 'registration_closed';
  perform public.t_ok('registration closed blocks lookup + submission');
end $$;

set role authenticated;
select set_config('request.jwt.claims', '{"role":"authenticated","sub":"22222222-2222-2222-2222-222222222222"}', false);
update public.campaign_settings set registration_open = true, registration_deadline = now() - interval '1 minute';
set role anon;
select set_config('request.jwt.claims', '{"role":"anon"}', false);
do $$ begin
  assert public.submit_tshirt_size('PSO', 'RACE01', 'M', '9999')->>'status' = 'deadline_passed';
  perform public.t_ok('deadline passed blocks submission');
end $$;

set role authenticated;
select set_config('request.jwt.claims', '{"role":"authenticated","sub":"22222222-2222-2222-2222-222222222222"}', false);
update public.campaign_settings set registration_deadline = null, registration_open_date = now() + interval '1 day';
set role anon;
select set_config('request.jwt.claims', '{"role":"anon"}', false);
do $$ begin
  assert public.submit_tshirt_size('PSO', 'RACE01', 'M', '9999')->>'status' = 'registration_not_open';
  perform public.t_ok('registration not yet open blocks submission');
end $$;

set role authenticated;
select set_config('request.jwt.claims', '{"role":"authenticated","sub":"22222222-2222-2222-2222-222222222222"}', false);
update public.campaign_settings set registration_open_date = null, allow_size_update = true;
set role anon;
select set_config('request.jwt.claims', '{"role":"anon"}', false);
select set_config('request.headers', '{"x-forwarded-for":"10.0.0.5"}', false);
do $$ declare r jsonb; begin
  r := public.submit_tshirt_size('PSO', 'PSO0004', 'XXL', '4444');
  assert r->>'status' = 'updated' and r->>'previous_size' = 'L' and r->>'size' = 'XXL', r::text;
  perform public.t_ok('allow_size_update = true: verified employee can change size (status updated, audited)');
end $$;

set role authenticated;
select set_config('request.jwt.claims', '{"role":"authenticated","sub":"22222222-2222-2222-2222-222222222222"}', false);
update public.campaign_settings set allow_size_update = false, verification_mode = 'none';
do $$ begin
  assert exists (select 1 from public.audit_logs where action_type = 'size_updated_by_employee');
  assert exists (select 1 from public.audit_logs where action_type = 'settings_updated' and actor_id = '22222222-2222-2222-2222-222222222222');
  perform public.t_ok('audit has employee self-update and settings changes');
end $$;
set role anon;
select set_config('request.jwt.claims', '{"role":"anon"}', false);
select set_config('request.headers', '{"x-forwarded-for":"10.0.0.6"}', false);
do $$ declare r jsonb; begin
  r := public.lookup_employee('PSO', 'NOPE1');                 assert r->>'status' = 'not_found', r::text;
  r := public.lookup_employee('PSO', 'PSO0009');               assert r->>'status' = 'inactive';
  r := public.lookup_employee('DSM', 'PSO0008');               assert r->>'status' = 'ok' and (r->>'already_submitted')::boolean and r->>'submitted_size' is null, 'size hidden without verification';
  r := public.submit_tshirt_size('PSO', 'PSO0009', 'M');       assert r->>'status' = 'inactive';
  r := public.submit_tshirt_size('DSM', 'PSO0008', 'M');       assert r->>'status' = 'duplicate' and r->>'submitted_size' is null;
  perform public.t_ok('no-PIN mode: not_found, inactive, duplicate (size hidden because unverified)');
end $$;

-- ======================= RATE LIMITING / IP SPOOFING =======================
select set_config('request.headers', '{"x-forwarded-for":"10.9.9.9"}', false);
do $$ declare r jsonb; i int; limited int := 0; begin
  for i in 1..45 loop
    r := public.lookup_employee('PSO', 'ZZ' || i, null, '192.168.0.' || i);   -- anon tries to spoof a fresh IP each call
    if r->>'status' = 'rate_limited' then limited := limited + 1; end if;
  end loop;
  assert limited = 5, 'expected 5 limited calls, got ' || limited;
  perform public.t_ok('rate limit: 40 lookups / 10 min per IP; anon cannot spoof p_client_ip');
end $$;

-- ======================= ANALYTICS =======================
do $$ begin
  perform public.track_event('profile_generated');
  perform public.track_event('profile_generated');
  perform public.track_event('timeline_generated');
  perform public.track_event('evil');
end $$;
reset role;
do $$ begin
  assert (select sum(event_count) from public.campaign_analytics where event_type = 'profile_generated') = 2;
  assert (select count(*) from public.campaign_analytics) = 2;
  perform public.t_ok('anonymous analytics counters (unknown event types ignored)');
end $$;


-- ======================= ROLE-SCOPED CODES (same code, different designation) =======================
reset role;
update public.campaign_settings set verification_mode = 'pin';
do $$
declare ok boolean := false; r jsonb; v_pso uuid; v_rh uuid;
begin
  -- designation is constrained to PSO / DSM (RH role removed) and stored uppercase
  begin insert into public.employees (employee_code, full_name, designation, region_name) values ('BAD1','x','Sales','R');
  exception when check_violation then ok := true; end;
  assert ok, 'designation check';
  insert into public.employees (employee_code, full_name, designation, region_name) values ('47','TEST PSO FORTYSEVEN','pso','TEST-A') returning id into v_pso;
  insert into public.employees (employee_code, full_name, designation, region_name) values ('47','TEST DSM FORTYSEVEN','dsm','TEST-B') returning id into v_rh;
  assert (select designation from public.employees where id = v_pso) = 'PSO', 'designation uppercased';
  ok := false;
  begin insert into public.employees (employee_code, full_name, designation, region_name) values ('RHX1','x','RH','R');
  exception when check_violation then ok := true; end;
  assert ok, 'RH designation must be rejected';
  ok := false;
  begin insert into public.employees (employee_code, full_name, designation, region_name) values ('47','Dup','PSO','R');
  exception when unique_violation then ok := true; end;
  assert ok, 'same role + same code must be unique';
  -- PIN = territory code (hashed through the normal mechanism)
  insert into public.employee_verification (employee_id, pin_hash)
  select id, extensions.crypt(employee_code, extensions.gen_salt('bf', 6)) from public.employees where id in (v_pso, v_rh);
  perform public.t_ok('same code allowed across roles (PSO 47 / DSM 47); duplicate role+code rejected; designation CHECK (RH rejected) + uppercase');
end $$;

truncate public.rate_limits;
set role anon;
select set_config('request.jwt.claims', '{"role":"anon"}', false);
select set_config('request.headers', '{"x-forwarded-for":"10.7.7.7"}', false);
do $$
declare r jsonb;
begin
  r := public.lookup_employee('PSO', '47', '47');
  assert r->>'status' = 'ok' and r->'employee'->>'full_name' = 'TEST PSO FORTYSEVEN' and r->'employee'->>'designation' = 'PSO', r::text;
  r := public.lookup_employee('DSM', '47', '47');
  assert r->>'status' = 'ok' and r->'employee'->>'full_name' = 'TEST DSM FORTYSEVEN' and r->'employee'->>'region_name' = 'TEST-B', r::text;
  r := public.lookup_employee('RH', '47', '47');
  assert r->>'status' = 'invalid_role', 'RH role is removed: ' || r::text;
  r := public.lookup_employee('rh', '47', '48');
  assert r->>'status' = 'invalid_role', r::text;
  r := public.lookup_employee(null, '47', '47');
  assert r->>'status' = 'invalid_role', r::text;
  r := public.lookup_employee('CEO', '47', '47');
  assert r->>'status' = 'invalid_role', r::text;
  perform public.t_ok('lookup is role-scoped: PSO 47 and DSM 47 return different people with PIN = code; RH and missing/unknown role return invalid_role');

  -- a submission for one role does not block the other
  r := public.submit_tshirt_size('DSM', '47', 'L', '47');
  assert r->>'status' = 'ok' and r->'employee'->>'full_name' = 'TEST DSM FORTYSEVEN', r::text;
  r := public.submit_tshirt_size('PSO', '47', 'M', '47');
  assert r->>'status' = 'ok' and r->'employee'->>'full_name' = 'TEST PSO FORTYSEVEN', r::text;
  r := public.submit_tshirt_size('DSM', '47', 'S', '47');
  assert r->>'status' = 'duplicate', r::text;
  r := public.submit_tshirt_size('RH', '47', 'S', '47');
  assert r->>'status' = 'invalid_role', r::text;
  perform public.t_ok('submission is per person: PSO 47 and DSM 47 register independently; second DSM 47 submit is a duplicate; RH role rejected');
end $$;

reset role;
set role authenticated;
select set_config('request.jwt.claims', '{"role":"authenticated","sub":"22222222-2222-2222-2222-222222222222"}', false);
do $$
declare r jsonb; n int;
begin
  -- import: duplicate = same role + code; same code with another role is fine
  r := public.admin_import_employees('[
    {"row":2,"employee_code":"19","full_name":"TEST PSO NINETEEN","designation":"PSO","region_name":"TEST-A"},
    {"row":3,"employee_code":"19","full_name":"TEST DSM NINETEEN","designation":"DSM","region_name":"TEST-B"}
  ]', '{"dry_run":true}');
  assert (r->>'ok')::boolean and (r->'summary'->>'new_employees')::int = 2, r::text;
  r := public.admin_import_employees('[
    {"row":2,"employee_code":"19","full_name":"TEST PSO NINETEEN","designation":"PSO","region_name":"TEST-A"},
    {"row":3,"employee_code":"19","full_name":"TEST PSO NINETEEN AGAIN","designation":"pso","region_name":"TEST-A"},
    {"row":4,"employee_code":"20","full_name":"TEST","designation":"Manager","region_name":"TEST-A"}
  ]', '{"dry_run":true}');
  assert not (r->>'ok')::boolean and jsonb_array_length(r->'errors') = 3, r::text;
  assert exists (select 1 from jsonb_array_elements(r->'errors') e where e->>'message' like 'Duplicate employee records%');
  assert exists (select 1 from jsonb_array_elements(r->'errors') e where e->>'message' like 'Designation must be PSO or DSM%');
  -- an RH row in the file is rejected with a clear message
  r := public.admin_import_employees('[{"row":2,"employee_code":"21","full_name":"TEST RH","designation":"RH","region_name":"TEST-A"}]', '{"dry_run":true}');
  assert not (r->>'ok')::boolean and exists (select 1 from jsonb_array_elements(r->'errors') e where e->>'message' = 'Designation must be PSO or DSM (found "RH")'), r::text;
  r := public.admin_import_employees('[
    {"row":2,"employee_code":"19","full_name":"TEST PSO NINETEEN","designation":"PSO","region_name":"TEST-A","pin":"19"},
    {"row":3,"employee_code":"19","full_name":"TEST DSM NINETEEN","designation":"DSM","region_name":"TEST-B","pin":"G20"}
  ]', '{"dry_run":false}');
  assert (r->>'applied')::boolean and (select count(*) from public.employees where employee_code = '19') = 2, r::text;
  -- re-import is idempotent and matches by role + code (no new rows)
  r := public.admin_import_employees('[
    {"row":2,"employee_code":"19","full_name":"TEST PSO NINETEEN","designation":"PSO","region_name":"TEST-A"},
    {"row":3,"employee_code":"19","full_name":"TEST DSM NINETEEN","designation":"DSM","region_name":"TEST-B"}
  ]', '{"dry_run":false}');
  assert (r->'summary'->>'new_employees')::int = 0 and (r->'summary'->>'unchanged')::int = 2, r::text;
  perform public.t_ok('import: duplicates are role+code; same code in two roles imports as two people; re-import matches by role+code; PIN may be letters/digits');

  -- set every PIN to the territory code
  n := public.admin_set_pins_to_code(false);
  assert n = (select count(*) from public.employees where is_active), n::text;
  assert exists (select 1 from public.audit_logs where action_type = 'pins_set_to_code');
  assert not exists (select 1 from public.audit_logs where new_value::text like '%pin_hash%');
  perform public.t_ok('admin_set_pins_to_code: PIN = own code for all active employees (hashed, audited)');
end $$;
reset role;
set role anon;
select set_config('request.jwt.claims', '{"role":"anon"}', false);
select set_config('request.headers', '{"x-forwarded-for":"10.7.7.8"}', false);
do $$
declare r jsonb; ok boolean := false;
begin
  r := public.lookup_employee('DSM', '19', '19');
  assert r->>'status' = 'ok' and r->'employee'->>'full_name' = 'TEST DSM NINETEEN', r::text;
  r := public.lookup_employee('PSO', '19', '19');
  assert r->>'status' = 'ok' and r->'employee'->>'full_name' = 'TEST PSO NINETEEN', r::text;
  r := public.lookup_employee('PSO', '19', 'g20');
  assert r->>'status' = 'verification_failed', 'PIN is case-sensitive';
  ok := false;
  begin perform public.admin_set_pins_to_code(false);
  exception when insufficient_privilege then ok := true; end;
  assert ok, 'anon cannot set PINs';
  perform public.t_ok('PIN = code works through the public RPC; case-sensitive; anon cannot call admin_set_pins_to_code');
end $$;
reset role;
-- cleanup of the role-scoped fixtures so later blocks keep their original counts
delete from public.tshirt_submissions where employee_id in (select id from public.employees where employee_code in ('47','19'));
delete from public.employees where employee_code in ('47','19');
update public.employee_verification set pin_hash = extensions.crypt('9999', extensions.gen_salt('bf', 6)), failed_attempts = 0, locked_until = null
 where employee_id = (select id from public.employees where employee_code = 'RACE01');   -- restore the fixture PIN used by the concurrency test
truncate public.rate_limits;

-- leave verification on for concurrency test
update public.campaign_settings set verification_mode = 'pin';
