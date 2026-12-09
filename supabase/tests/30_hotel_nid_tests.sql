-- LOCAL TESTS for the Hotel Room Booking – Mandatory NID Submission module.
-- Synthetic data only. Run via run_local_tests.sh (after 20_raffle_photo_tests.sql).
\set ON_ERROR_STOP 1
\set QUIET 1
set client_min_messages = notice;

insert into public.employees (employee_code, full_name, designation, region_name) values
  ('NID001', 'NID TEST ONE',   'PSO', 'NID TEST REGION A'),
  ('NID002', 'NID TEST TWO',   'DSM', 'NID TEST REGION B'),
  ('007NID', 'NID TEST THREE', 'PSO', 'NID TEST REGION A');
insert into public.employee_verification (employee_id, pin_hash, pin_set_at)
select id, extensions.crypt(employee_code, extensions.gen_salt('bf', 6)), now() from public.employees where employee_code in ('NID001','NID002','007NID');

-- snapshot of every pre-existing table, to prove the module never touches them
create temp table t_before as
select 'employees' t, md5(string_agg(x::text, '|' order by x::text)) h from public.employees x
union all select 'tshirt_submissions', md5(coalesce(string_agg(x::text, '|' order by x::text), '')) from public.tshirt_submissions x
union all select 'employee_photos', md5(coalesce(string_agg(x::text, '|' order by x::text), '')) from public.employee_photos x
union all select 'campaign_settings', md5(string_agg(x::text, '|' order by x::text)) from public.campaign_settings x
union all select 'admin_profiles', md5(string_agg(x::text, '|' order by x::text)) from public.admin_profiles x
union all select 'raffle_winners', md5(coalesce(string_agg(x::text, '|' order by x::text), '')) from public.raffle_winners x;
grant select on t_before to authenticated;

-- ---------------- access control ----------------
set role authenticated;
do $$
declare ok boolean;
begin
  perform public.t_as('11111111-1111-1111-1111-111111111111');
  assert public.hotel_nid_access('view') and public.hotel_nid_access('manage') and public.hotel_nid_access('export'), 'super admin has full hotel access';
  perform public.t_as('22222222-2222-2222-2222-222222222222');   -- campaign_admin without a grant
  assert not public.hotel_nid_access('view'), 'campaign_admin has no NID access without a grant';
  ok := false; begin perform public.hotel_nid_admin_list(); exception when insufficient_privilege then ok := true; end;
  assert ok, 'campaign_admin cannot list NIDs';
  perform public.t_as('55555555-5555-5555-5555-555555555555');   -- raffle operator
  ok := false; begin perform public.hotel_nid_admin_list(); exception when insufficient_privilege then ok := true; end;
  assert ok, 'raffle operator cannot list NIDs';
  ok := false; begin perform public.hotel_nid_export_start('combined_pdf', '{}', '{}', 'x.pdf'); exception when insufficient_privilege then ok := true; end;
  assert ok, 'raffle operator cannot start an export';
  perform public.t_as('33333333-3333-3333-3333-333333333333');   -- viewer
  ok := false; begin perform public.hotel_nid_get_settings(); exception when insufficient_privilege then ok := true; end;
  assert ok, 'viewer cannot read NID settings';
  ok := false; begin perform public.hotel_nid_set_permission('22222222-2222-2222-2222-222222222222', true, true, false); exception when insufficient_privilege then ok := true; end;
  assert ok, 'only a super admin can grant hotel permission';
  perform public.t_ok('NID access: super admin only by default; campaign_admin, raffle operator, viewer denied');
end $$;
reset role;

do $$
declare ok boolean;
begin
  set local role anon;
  ok := false; begin perform 1 from public.hotel_nid_documents; exception when insufficient_privilege then ok := true; end;
  assert ok, 'anon cannot read hotel_nid_documents';
  ok := false; begin perform public.hotel_nid_employee_begin('PSO','NID001','NID001','1.1.1.1', repeat('a',64)); exception when insufficient_privilege then ok := true; end;
  assert ok, 'anon cannot call the service-role employee functions';
  ok := false; begin perform public.hotel_nid_doc_paths(array[gen_random_uuid()]); exception when insufficient_privilege then ok := true; end;
  assert ok, 'anon cannot read document paths';
  reset role;
  set local role authenticated;
  perform public.t_as('11111111-1111-1111-1111-111111111111');
  ok := false; begin perform public.hotel_nid_doc_paths(array[gen_random_uuid()]); exception when insufficient_privilege then ok := true; end;
  assert ok, 'even a super admin cannot read storage paths directly (signed URLs come from the Edge Function)';
  ok := false; begin perform 1 from public.hotel_nid_submissions; exception when insufficient_privilege then ok := true; end;
  assert ok, 'authenticated cannot select hotel_nid_submissions directly';
  assert (public.public_hotel_nid_settings()->>'max_file_size_mb')::int = 10, 'default max size 10 MB';
  perform public.t_ok('NID tables deny by default; storage paths only via service role; public settings readable');
end $$;

-- ---------------- employee flow (service role = Edge Function) ----------------
set role service_role;
do $$
declare r jsonb; e uuid; s jsonb; tok text := repeat('b', 64);
begin
  r := public.hotel_nid_employee_begin('PSO', 'NID001', 'wrong', '10.9.0.1', tok);
  assert r->>'status' = 'verification_failed', 'wrong PIN rejected: ' || r::text;
  r := public.hotel_nid_employee_begin('PSO', 'NID001', 'NID001', '10.9.0.1', tok);
  assert r->>'status' = 'ok', 'employee verified';
  e := (r->>'employee_id')::uuid;
  assert r->'employee'->>'full_name' = 'NID TEST ONE' and r->'nid'->>'submission_status' = 'not_submitted', 'state not submitted';
  assert public.hotel_nid_session_employee(tok) = e, 'session resolves to the employee';
  assert public.hotel_nid_session_employee(repeat('c', 64)) is null, 'unknown token rejected';
  assert not (r::text ilike '%emp/%'), 'begin response contains no NID path';

  r := public.hotel_nid_employee_submit(e);
  assert r->>'status' = 'both_sides_required', 'submit blocked with no documents';

  r := public.hotel_nid_register_upload(e, null, 'employee', jsonb_build_array(jsonb_build_object('side','front',
        'original_path','emp/'||e||'/front-1.jpg','normalized_path','emp/'||e||'/front-1-n.jpg','filename','f.jpg','mime_type','image/jpeg','file_size',1000)));
  assert r->>'status' = 'ok' and r->'nid'->>'submission_status' = 'front_uploaded', 'front uploaded';
  r := public.hotel_nid_employee_submit(e);
  assert r->>'status' = 'both_sides_required', 'submit blocked with front only (draft not complete)';
  r := public.hotel_nid_register_upload(e, null, 'employee', jsonb_build_array(jsonb_build_object('side','back',
        'original_path','emp/'||e||'/back-1.pdf','normalized_path','emp/'||e||'/back-1-n.jpg','filename','b.pdf','mime_type','application/pdf','file_size',2000)));
  assert r->'nid'->>'submission_status' = 'draft_incomplete' and r->'nid'->>'readiness' = 'not_ready', 'both uploaded = draft until Submit';
  -- replacement keeps one active front; old files returned for deletion
  r := public.hotel_nid_register_upload(e, null, 'employee', jsonb_build_array(jsonb_build_object('side','front',
        'original_path','emp/'||e||'/front-2.png','normalized_path','emp/'||e||'/front-2-n.jpg','filename','f2.png','mime_type','image/png','file_size',1500)));
  assert (select count(*) from public.hotel_nid_documents d join public.hotel_nid_submissions x on x.id = d.submission_id
           where x.employee_id = e and d.document_side = 'front' and d.document_status = 'active') = 1, 'one active front';
  assert r->'replaced_paths' @> to_jsonb(array['emp/'||e||'/front-1.jpg', 'emp/'||e||'/front-1-n.jpg']), 'replaced files returned';
  -- wrong employee path rejected
  begin
    perform public.hotel_nid_register_upload(e, null, 'employee', jsonb_build_array(jsonb_build_object('side','back',
        'original_path','emp/'||gen_random_uuid()||'/x.jpg','normalized_path','emp/'||e||'/y.jpg','filename','x','mime_type','image/jpeg','file_size',10)));
    assert false, 'foreign path accepted';
  exception when invalid_parameter_value then null; end;
  r := public.hotel_nid_employee_submit(e);
  assert r->>'status' = 'ok' and r->>'full_name' = 'NID TEST ONE', 'submit ok';
  assert r->'nid'->>'submission_status' = 'both_sides_submitted' and r->'nid'->>'readiness' = 'ready', 'complete + ready (verification off)';
  perform public.t_ok('employee flow: PIN check, draft not counted, both sides required, one active side, submit → Both Sides Submitted');

  -- combined PDF: front, back and source share the PDF original
  r := public.hotel_nid_employee_begin('DSM', 'NID002', 'NID002', '10.9.0.2', repeat('d', 64));
  e := (r->>'employee_id')::uuid;
  r := public.hotel_nid_register_upload(e, null, 'employee', jsonb_build_array(
        jsonb_build_object('side','front','original_path','emp/'||e||'/c.pdf','normalized_path','emp/'||e||'/c-f.jpg','filename','c.pdf','mime_type','application/pdf','file_size',3000),
        jsonb_build_object('side','back','original_path','emp/'||e||'/c.pdf','normalized_path','emp/'||e||'/c-b.jpg','filename','c.pdf','mime_type','application/pdf','file_size',3000),
        jsonb_build_object('side','combined_source_pdf','original_path','emp/'||e||'/c.pdf','normalized_path',null,'filename','c.pdf','mime_type','application/pdf','file_size',3000)));
  assert r->'nid'->>'submission_status' = 'draft_incomplete' and (r->'nid'->>'combined_source')::boolean, 'combined PDF registered';
  -- replacing only the front keeps the PDF (still used by the back)
  r := public.hotel_nid_register_upload(e, null, 'employee', jsonb_build_array(jsonb_build_object('side','front',
        'original_path','emp/'||e||'/f.jpg','normalized_path','emp/'||e||'/f-n.jpg','filename','f.jpg','mime_type','image/jpeg','file_size',100)));
  assert not (r->'replaced_paths' ? ('emp/'||e||'/c.pdf')), 'shared PDF kept while the back still uses it';
  assert r->'replaced_paths' ? ('emp/'||e||'/c-f.jpg'), 'old front image released';
  r := public.hotel_nid_employee_remove(e, 'back');
  assert r->'removed_paths' ? ('emp/'||e||'/c.pdf') and r->'nid'->>'submission_status' = 'front_uploaded', 'removing the back releases the PDF';
  perform public.t_ok('combined PDF: source preserved, shared original kept until no side uses it; draft remove works');
end $$;
reset role;

-- ---------------- admin verification, resubmission, settings ----------------
set role authenticated;
do $$
declare e uuid; r jsonb; n int; ok boolean;
begin
  perform public.t_as('11111111-1111-1111-1111-111111111111');
  select id into e from public.employees where employee_code = 'NID001';
  select count(*) into n from public.hotel_nid_admin_list();
  assert n = (select count(*) from public.employees), 'admin list covers every employee';
  assert (select submission_status from public.hotel_nid_admin_list() where employee_code = '007NID') = 'not_submitted', 'leading-zero code listed';
  r := public.hotel_nid_update_settings('{"admin_verification": true}');
  assert (select submission_status from public.hotel_nid_admin_list() where employee_id = e) = 'under_review', 'verification on → Under Review';
  assert (select hotel_booking_readiness from public.hotel_nid_admin_list() where employee_id = e) = 'not_ready', 'not ready until verified';
  r := public.hotel_nid_admin_verify(e, null);
  assert r->>'status' = 'ok' and (select hotel_booking_readiness from public.hotel_nid_admin_list() where employee_id = e) = 'ready', 'verified → ready';
  r := public.hotel_nid_admin_request_resubmission(e, '');
  assert r->>'status' = 'reason_required', 'reason required';
  r := public.hotel_nid_admin_request_resubmission(e, 'Back side blurred');
  assert (select submission_status from public.hotel_nid_admin_list() where employee_id = e) = 'resubmission_required', 'resubmission required';
  ok := false; begin perform public.hotel_nid_update_settings('{"max_file_size_mb": 50}'); exception when check_violation then ok := true; end;
  assert ok, 'max file size bounded (1–20 MB)';
  r := public.hotel_nid_set_permission('22222222-2222-2222-2222-222222222222', true, false, false);
  perform public.t_as('22222222-2222-2222-2222-222222222222');
  assert public.hotel_nid_access('view') and not public.hotel_nid_access('manage') and not public.hotel_nid_access('export'), 'granted view only';
  ok := false; begin perform public.hotel_nid_admin_verify(e, null); exception when insufficient_privilege then ok := true; end;
  assert ok, 'view-only admin cannot verify';
  ok := false; begin perform public.hotel_nid_export_start('combined_pdf', array[e], '{}', 'a.pdf'); exception when insufficient_privilege then ok := true; end;
  assert ok, 'view-only admin cannot bulk export';
  perform public.t_as('11111111-1111-1111-1111-111111111111');
  r := public.hotel_nid_set_permission('22222222-2222-2222-2222-222222222222', false, false, false);
  assert (select count(*) from jsonb_array_elements(public.hotel_nid_access_log_list(500)) x where x->>'action' in ('nid_verified','nid_resubmission_requested','nid_permission_changed')) >= 3, 'actions logged';
  perform public.t_ok('admin: verification setting, verify → ready, resubmission with reason, permission grants (view/manage/export) enforced, logged');
end $$;
reset role;

-- ---------------- employee locked after verification; export jobs ----------------
set role service_role;
do $$
declare e uuid; r jsonb;
begin
  select id into e from public.employees where employee_code = 'NID002';
  update public.hotel_nid_settings set allow_replacement = false;
  r := public.hotel_nid_register_upload(e, null, 'employee', jsonb_build_array(jsonb_build_object('side','back',
        'original_path','emp/'||e||'/b.jpg','normalized_path','emp/'||e||'/b-n.jpg','filename','b.jpg','mime_type','image/jpeg','file_size',100)));
  assert r->'nid'->>'submission_status' = 'draft_incomplete', 'draft can still be completed when replacement is off';
  r := public.hotel_nid_employee_submit(e);
  assert r->'nid'->>'submission_status' = 'under_review', 'verification on → Under Review';
  r := public.hotel_nid_register_upload(e, null, 'employee', jsonb_build_array(jsonb_build_object('side','back',
        'original_path','emp/'||e||'/b2.jpg','normalized_path','emp/'||e||'/b2-n.jpg','filename','b.jpg','mime_type','image/jpeg','file_size',100)));
  assert r->>'status' = 'nid_locked', 'no replacement after submission when replacement is disabled';
  update public.hotel_nid_settings set allow_replacement = true, submission_deadline = now() - interval '1 minute', submission_open_at = null;
  r := public.hotel_nid_register_upload(e, null, 'employee', jsonb_build_array(jsonb_build_object('side','back',
        'original_path','emp/'||e||'/b3.jpg','normalized_path','emp/'||e||'/b3-n.jpg','filename','b.jpg','mime_type','image/jpeg','file_size',100)));
  assert r->>'status' = 'nid_closed', 'deadline enforced';
  r := public.hotel_nid_register_upload(e, null, 'admin', jsonb_build_array(jsonb_build_object('side','back',
        'original_path','emp/'||e||'/b4.jpg','normalized_path','emp/'||e||'/b4-n.jpg','filename','b.jpg','mime_type','image/jpeg','file_size',100)));
  assert r->>'status' = 'ok' and r->'nid'->>'submission_status' = 'under_review', 'admin replace after deadline keeps the submission complete';
  update public.hotel_nid_settings set submission_deadline = null;
  perform public.t_ok('replacement lock, deadline window, admin replace-on-behalf');
end $$;
reset role;

set role authenticated;
do $$
declare j uuid; ok boolean; r jsonb;
begin
  perform public.t_as('11111111-1111-1111-1111-111111111111');
  j := public.hotel_nid_export_start('combined_pdf', array(select id from public.employees where employee_code like 'NID%'), '{"regions":"all"}', 'Furoclav_Hotel_Booking_All_NID_2026.pdf');
  perform public.hotel_nid_export_update(j, 2, 'completed', '[]'::jsonb, null);
  assert (select x->>'export_status' from jsonb_array_elements(public.hotel_nid_export_list()) x where (x->>'id')::uuid = j) = 'completed', 'job completed';
  ok := false; begin perform public.hotel_nid_export_update(j, 2, 'completed', null, 'jobs/other/x.pdf'); exception when invalid_parameter_value then ok := true; end;
  assert ok, 'temporary path must belong to the job';
  perform public.t_as('22222222-2222-2222-2222-222222222222');
  ok := false; begin perform public.hotel_nid_export_update(j, 2, 'failed', null, null); exception when insufficient_privilege then ok := true; end;
  assert ok, 'another admin cannot update the job';
  perform public.t_as('11111111-1111-1111-1111-111111111111');
  perform set_config('t.job', j::text, false);
end $$;
reset role;
update public.hotel_nid_export_jobs set expires_at = now() - interval '1 hour' where id = current_setting('t.job')::uuid;
set role authenticated;
do $$
declare j uuid := current_setting('t.job')::uuid; r jsonb;
begin
  perform public.t_as('11111111-1111-1111-1111-111111111111');
  r := public.hotel_nid_export_expire();
  assert (select x->>'export_status' from jsonb_array_elements(public.hotel_nid_export_list()) x where (x->>'id')::uuid = j) = 'expired', 'expired';
  perform public.t_ok('export jobs: tracked, owner-only updates, expiry');
end $$;
reset role;

-- ---------------- retention purge touches NID tables only ----------------
set role service_role;
do $$
declare r jsonb;
begin
  r := public.hotel_nid_purge(null);
  assert r->>'status' = 'ok' and jsonb_array_length(r->'paths') > 0, 'paths returned for deletion';
  assert not exists (select 1 from public.hotel_nid_documents) and not exists (select 1 from public.hotel_nid_submissions), 'NID data deleted';
end $$;
reset role;
do $$ begin
  assert not exists (
    select 1 from t_before b join (
      select 'employees' t, md5(string_agg(x::text, '|' order by x::text)) h from public.employees x
      union all select 'tshirt_submissions', md5(coalesce(string_agg(x::text, '|' order by x::text), '')) from public.tshirt_submissions x
      union all select 'employee_photos', md5(coalesce(string_agg(x::text, '|' order by x::text), '')) from public.employee_photos x
      union all select 'campaign_settings', md5(string_agg(x::text, '|' order by x::text)) from public.campaign_settings x
      union all select 'admin_profiles', md5(string_agg(x::text, '|' order by x::text)) from public.admin_profiles x
      union all select 'raffle_winners', md5(coalesce(string_agg(x::text, '|' order by x::text), '')) from public.raffle_winners x) a
    on a.t = b.t where a.h is distinct from b.h), 'pre-existing tables changed';
  perform public.t_ok('retention purge deletes NID data only; employees, T-shirt sizes, photos, settings, admins, raffle unchanged');
end $$;
