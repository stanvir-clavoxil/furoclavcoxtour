-- LOCAL TESTS for admin roles, employee photos and the Grand Raffle Draw engine.
-- Synthetic data only. Run via run_local_tests.sh (after 10_rls_api_tests.sql).
\set ON_ERROR_STOP 1
\set QUIET 1
set client_min_messages = notice;

insert into auth.users (id, email) values
  ('55555555-5555-5555-5555-555555555555', 'operator@test.invalid'),
  ('66666666-6666-6666-6666-666666666666', 'gifts@test.invalid')
on conflict do nothing;
insert into public.admin_profiles (user_id, email, full_name, role) values
  ('55555555-5555-5555-5555-555555555555', 'operator@test.invalid', 'Test Operator', 'raffle_operator'),
  ('66666666-6666-6666-6666-666666666666', 'gifts@test.invalid', 'Test Gifts', 'gift_coordinator');
insert into public.employees (employee_code, full_name, designation, region_name)
select 'RF' || lpad(g::text, 2, '0'), 'RAFFLE TEST ' || g, case when g % 3 = 0 then 'DSM' else 'PSO' end, 'RAFFLE TEST REGION'
  from generate_series(1, 20) g;

create or replace function public.t_as(p_uid text) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('role','authenticated','sub',p_uid)::text, false);
$$;
grant execute on function public.t_as(text) to anon, authenticated;

-- ---------------- roles ----------------
set role authenticated;
do $$
declare ok boolean;
begin
  perform public.t_as('33333333-3333-3333-3333-333333333333');  -- viewer
  ok := false; begin perform public.raffle_create_session('x', 3, false, null); exception when insufficient_privilege then ok := true; end;
  assert ok, 'viewer cannot create a raffle session';
  perform public.t_as('22222222-2222-2222-2222-222222222222');  -- campaign_admin
  ok := false; begin perform public.raffle_create_session('x', 3, false, null); exception when insufficient_privilege then ok := true; end;
  assert ok, 'campaign_admin cannot operate the raffle';
  assert public.is_admin_writer(), 'campaign_admin is a campaign writer';
  perform public.t_as('66666666-6666-6666-6666-666666666666');  -- gift coordinator
  ok := false; begin perform public.raffle_create_session('x', 3, false, null); exception when insufficient_privilege then ok := true; end;
  assert ok, 'gift_coordinator cannot operate the raffle';
  assert not public.is_admin_writer(), 'gift_coordinator is not a campaign writer';
  perform public.t_as('55555555-5555-5555-5555-555555555555');  -- raffle operator
  assert public.is_raffle_operator() and not public.is_admin_writer(), 'operator role helpers';
  perform public.t_ok('admin roles: viewer / campaign_admin / gift_coordinator cannot operate the raffle; operator can');
end $$;
reset role;
do $$ begin
  assert not exists (select 1 from public.admin_profiles where role = 'admin'), 'legacy admin role migrated';
  perform public.t_ok('legacy role admin no longer exists (migrated to campaign_admin)');
end $$;

-- ---------------- CSPRNG uniformity ----------------
do $$
declare c int[]; i int; k int; chi numeric := 0; n int := 7; samples int := 70000; e numeric;
begin
  c := array_fill(0, array[n]);
  for i in 1..samples loop
    k := public.raffle_random_index(n);
    assert k between 0 and n - 1, 'index in range';
    c[k + 1] := c[k + 1] + 1;
  end loop;
  e := samples::numeric / n;
  for i in 1..n loop chi := chi + (c[i] - e)^2 / e; end loop;
  assert chi < 22.46, 'chi-square too large (df=6, p=0.001): ' || chi;   -- uniform
  assert public.raffle_random_index(1) = 0;
  perform public.t_ok('raffle_random_index: 70,000 CSPRNG samples uniform over 7 buckets (chi2=' || round(chi, 2) || ' < 22.46)');
end $$;

-- ---------------- photos ----------------
set role authenticated;
do $$
declare v_emp uuid; r jsonb; ok boolean;
begin
  perform public.t_as('22222222-2222-2222-2222-222222222222');
  select id into v_emp from public.employees where employee_code = 'RF01';
  ok := false; begin perform public.admin_set_employee_photo(v_emp, 'emp/other/x.jpg', 'x.jpg', false); exception when invalid_parameter_value then ok := true; end;
  assert ok, 'path must belong to the employee';
  r := public.admin_set_employee_photo(v_emp, 'emp/' || v_emp || '/a.jpg', 'RF01.jpg', false);
  assert r->>'status' = 'ok' and jsonb_array_length(r->'replaced_paths') = 0, r::text;
  r := public.admin_set_employee_photo(v_emp, 'emp/' || v_emp || '/b.jpg', 'RF01.jpg', true);
  assert r->'replaced_paths'->>0 = 'emp/' || v_emp || '/a.jpg', r::text;
  assert (select count(*) from public.employee_photos where employee_id = v_emp and photo_status = 'active') = 1;
  assert (select has_photo from public.v_employee_master where id = v_emp);
  perform public.t_as('33333333-3333-3333-3333-333333333333');
  ok := false; begin perform public.admin_set_employee_photo(v_emp, 'emp/' || v_emp || '/c.jpg', 'c', false); exception when insufficient_privilege then ok := true; end;
  assert ok, 'viewer cannot set photos';
  perform public.t_ok('employee photos: one active photo per employee, replacement returns old path, path bound to employee, viewer blocked');
end $$;
reset role;
set role anon;
select set_config('request.jwt.claims', '{"role":"anon"}', false);
do $$
declare ok boolean; t text;
begin
  foreach t in array array['employee_photos','raffle_sessions','raffle_gifts','raffle_participants','raffle_winners','raffle_live_state','raffle_audit_logs'] loop
    ok := false; begin execute format('select count(*) from public.%I', t); exception when insufficient_privilege then ok := true; end;
    assert ok, 'anon could read ' || t;
  end loop;
  ok := false; begin perform public.photo_verify_employee('PSO','RF01','RF01','1.1.1.1'); exception when insufficient_privilege then ok := true; end;
  assert ok, 'anon cannot call photo_verify_employee';
  ok := false; begin perform public.raffle_draw(gen_random_uuid(), 1, 'abcdefgh1'); exception when insufficient_privilege then ok := true; end;
  assert ok, 'anon cannot draw';
  assert public.public_raffle_status()->>'status' = 'coming_soon';
  perform public.t_ok('anon: no access to photo/raffle tables or RPCs; public raffle status = coming_soon');
end $$;
reset role;

-- ---------------- production session: full flow ----------------
set role authenticated;
do $$
declare
  sid uuid; r jsonb; w1 uuid; w2 uuid; w4 uuid; p jsonb; ok boolean; v_ver bigint; g int;
begin
  perform public.t_as('55555555-5555-5555-5555-555555555555');
  p := public.raffle_preview_participants('{"regions":["RAFFLE TEST REGION"]}');
  assert (p->>'eligible')::int = 20 and (p->>'with_photo')::int = 1, p::text;
  p := public.raffle_preview_participants('{"regions":["RAFFLE TEST REGION"],"designations":["DSM"]}');
  assert (p->>'eligible')::int = 6, p::text;
  p := public.raffle_preview_participants('{"include":["PSO:RF01","DSM:RF03","PSO:NOPE"],"exclude":["DSM:RF03"]}');
  assert (p->>'eligible')::int = 1 and p->'unmatched_list_entries'->>0 = 'PSO:NOPE', p::text;
  perform public.t_ok('participant preview: region / designation / include list / exclusions / unmatched entries');

  sid := public.raffle_create_session('Test Grand Raffle', 5, false, '{"regions":["RAFFLE TEST REGION"]}');
  assert (select count(*) from public.raffle_gifts where session_id = sid) = 5;
  assert (select gift_name from public.raffle_gifts where session_id = sid and gift_number = 1) = 'Android mobile';
  assert (select gift_name from public.raffle_gifts where session_id = sid and gift_number = 4) = 'Suit Pieces';
  r := public.raffle_update_session(sid, '{"total_gifts":50}');
  r := public.raffle_set_ready(sid);
  assert r->>'status' = 'not_enough_participants', r::text;
  r := public.raffle_update_session(sid, '{"total_gifts":5}');
  r := public.raffle_set_ready(sid);
  assert r->>'status' = 'ok' and (r->>'eligible')::int = 20, r::text;
  perform public.t_ok('session setup: default gift names, not-enough-participants guard, ready');

  r := public.raffle_draw(sid, 5, 'key-before-start');
  assert r->>'status' = 'session_not_live', r::text;
  r := public.raffle_start_session(sid);
  assert r->>'status' = 'ok' and (r->>'participants')::int = 20, r::text;
  assert public.public_raffle_status()->>'status' = 'live';
  r := public.raffle_update_session(sid, '{"total_gifts":3}');
  assert r->>'status' = 'session_locked', 'gift count locked after start';

  r := public.raffle_draw(sid, 4, 'key-wrong-order');
  assert r->>'status' = 'not_next_gift' and (r->>'next_gift')::int = 5, r::text;
  r := public.raffle_draw(sid, 5, 'key-gift5-a');
  assert r->>'status' = 'ok', r::text;
  w1 := (r->'winner'->>'winner_id')::uuid;
  assert (r->'winner'->>'candidate_count')::int = 20;
  r := public.raffle_draw(sid, 5, 'key-gift5-a');
  assert r->>'replayed' = 'true' and (r->'winner'->>'winner_id')::uuid = w1, 'idempotent replay returns same winner';
  r := public.raffle_draw(sid, 5, 'key-gift5-b');
  assert r->>'status' = 'already_drawn' and (r->'winner'->>'winner_id')::uuid = w1, 'second draw of same gift returns existing winner';
  r := public.raffle_draw(sid, 4, 'key-gift4-early');
  assert r->>'status' = 'awaiting_confirmation', r::text;
  perform public.t_ok('draw: descending order enforced, idempotency key replay, no second winner for a gift, confirm required before next');

  select state_version into v_ver from public.raffle_live_state where session_id = sid;
  assert (select current_stage from public.raffle_live_state where session_id = sid) = 'draw';
  assert (select presentation_payload->'winner'->>'winner_id' from public.raffle_live_state where session_id = sid)::uuid = w1;
  r := public.raffle_confirm_winner(w1);
  assert r->>'status' = 'ok' and (r->>'next_gift')::int = 4, r::text;
  assert (select state_version from public.raffle_live_state where session_id = sid) > v_ver;
  r := public.raffle_confirm_winner(w1);
  assert r->>'already_confirmed' = 'true';
  perform public.t_ok('live state: winner payload + version bump for presentation recovery; confirm idempotent');

  r := public.raffle_draw(sid, 4, 'key-gift4-a');
  w2 := (r->'winner'->>'winner_id')::uuid;
  r := public.raffle_redraw(w2, 'absent', 'x');
  assert r->>'status' = 'explanation_required';
  r := public.raffle_redraw(w2, 'bribe', 'not present at stage');
  assert r->>'status' = 'invalid_reason';
  r := public.raffle_redraw(w2, 'absent', 'Not present after three calls');
  assert r->>'status' = 'ok', r::text;
  assert (select winner_status from public.raffle_winners where id = w2) = 'voided';
  assert (select void_reason from public.raffle_winners where id = w2) like 'absent: Not present%';
  r := public.raffle_draw(sid, 4, 'key-gift4-b');
  assert r->>'status' = 'ok' and (r->'winner'->>'draw_attempt')::int = 2, r::text;
  w4 := (r->'winner'->>'winner_id')::uuid;
  assert (select participant_id from public.raffle_winners where id = w4) <> (select participant_id from public.raffle_winners where id = w2), 'voided winner not re-drawn';
  assert (r->'winner'->>'candidate_count')::int = 18, 'candidates exclude previous winner and voided winner';
  perform public.raffle_confirm_winner(w4);
  perform public.t_ok('redraw: reason + explanation required, original preserved as voided, attempt 2 excludes prior selections');

  r := public.raffle_set_status(sid, 'pause');
  assert r->>'status' = 'ok';
  r := public.raffle_draw(sid, 3, 'key-gift3-paused');
  assert r->>'status' = 'session_paused';
  assert public.public_raffle_status()->>'status' = 'paused';
  r := public.raffle_set_status(sid, 'resume');
  assert r->>'status' = 'ok';
  r := public.raffle_set_status(sid, 'complete');
  assert r->>'status' = 'gifts_remaining';
  for g in reverse 3..1 loop
    r := public.raffle_draw(sid, g, 'key-gift' || g || '-final');
    assert r->>'status' = 'ok', r::text;
    perform public.raffle_confirm_winner((r->'winner'->>'winner_id')::uuid);
  end loop;
  assert (select count(*) from public.raffle_winners where session_id = sid and winner_status = 'confirmed') = 5;
  assert (select count(distinct participant_id) from public.raffle_winners where session_id = sid) = 6;
  assert (select presentation_payload->>'all_done' from public.raffle_live_state where session_id = sid) = 'true';
  perform public.t_ok('pause blocks draws; complete blocked until all gifts done; 5 unique confirmed winners');

  perform public.t_as('66666666-6666-6666-6666-666666666666');
  r := public.raffle_mark_collected(w2, true);
  assert r->>'status' = 'winner_not_confirmed';
  r := public.raffle_mark_collected(w1, true);
  assert r->>'status' = 'ok';
  perform public.t_as('55555555-5555-5555-5555-555555555555');
  r := public.raffle_redraw(w1, 'declined', 'Declined after collecting');
  assert r->>'status' = 'gift_already_collected';
  r := public.raffle_set_status(sid, 'complete');
  assert r->>'status' = 'ok', r::text;
  assert public.public_raffle_status()->>'status' = 'completed';
  r := public.raffle_reset_rehearsal();
  assert exists (select 1 from public.raffle_sessions where id = sid), 'reset rehearsal keeps production';
  perform public.t_ok('gift collection by coordinator; collected gift cannot be redrawn; session completed');

  assert (select count(*) from public.raffle_audit_logs where session_id = sid and action_type = 'winner_selected') = 6;
  assert (select count(*) from public.raffle_audit_logs where session_id = sid and action_type = 'winner_voided') = 1;
  assert (select bool_and(eligible_candidate_count is not null and algorithm_version is not null)
            from public.raffle_audit_logs where session_id = sid and action_type = 'winner_selected');
  perform public.t_ok('audit: every selection logs candidate count + algorithm version; void logged');
end $$;
reset role;
do $$
declare ok boolean := false;
begin
  begin delete from public.raffle_sessions where not is_rehearsal; exception when insufficient_privilege then ok := true; end;
  assert ok, 'production session deletion must be blocked';
  perform public.t_ok('completed production session cannot be deleted (even by the database owner)');
end $$;

-- ---------------- rehearsal + fairness of the full draw path ----------------
set role authenticated;
do $$
declare sid uuid; r jsonb; i int; cnt int[]; chi numeric := 0; e numeric; n int := 10; runs int := 500; k int;
begin
  perform public.t_as('55555555-5555-5555-5555-555555555555');
  sid := public.raffle_create_session('Rehearsal', 15, true, null);
  r := public.raffle_start_session(sid);
  assert (r->>'participants')::int = 40, r::text;
  assert (select bool_and(is_fictional and employee_id is null) from public.raffle_participants where session_id = sid);
  assert public.public_raffle_status()->>'status' = 'completed', 'rehearsal never shows on the public status';
  for i in reverse 15..1 loop
    r := public.raffle_draw(sid, i, 'reh-' || i || '-' || sid);
    perform public.raffle_confirm_winner((r->'winner'->>'winner_id')::uuid);
  end loop;
  assert (select count(distinct participant_id) from public.raffle_winners where session_id = sid and winner_status = 'confirmed') = 15;
  r := public.raffle_reset_rehearsal();
  assert (r->>'deleted_sessions')::int = 1 and not exists (select 1 from public.raffle_sessions where is_rehearsal);
  perform public.t_ok('rehearsal: 40 fictional participants, 15 unique winners, Reset Rehearsal removes rehearsal data only');

  cnt := array_fill(0, array[n]);
  for i in 1..runs loop
    sid := public.raffle_create_session('Fairness', 1, true, '{"mode":"rehearsal","fictional_count":10}');
    perform public.raffle_start_session(sid);
    r := public.raffle_draw(sid, 1, 'fair-' || sid);
    k := substr(r->'winner'->>'employee_code', 2)::int;
    cnt[k] := cnt[k] + 1;
    perform public.raffle_reset_rehearsal();
  end loop;
  e := runs::numeric / n;
  for i in 1..n loop chi := chi + (cnt[i] - e)^2 / e; end loop;
  assert chi < 27.88, 'full draw path not uniform (df=9, p=0.001): chi2=' || chi || ' counts=' || cnt::text;
  perform public.t_ok('fairness: 500 end-to-end draws over 10 participants uniform (chi2=' || round(chi, 2) || ' < 27.88)');
end $$;
reset role;

-- fixture for the shell-level concurrency test
set role authenticated;
select public.t_as('55555555-5555-5555-5555-555555555555');
select set_config('furo.race_session', public.raffle_create_session('Race', 3, true, null)::text, false);
select public.raffle_start_session(current_setting('furo.race_session')::uuid);

-- ---- default gift names (migration 0820) ----
do $$
declare sid uuid; sid2 uuid; names text;
begin
  perform public.t_as('55555555-5555-5555-5555-555555555555');   -- raffle_operator
  assert (select jsonb_array_length(default_gifts) from public.campaign_settings) = 15;
  sid := public.raffle_create_session('Defaults production', 15, false, null);
  select string_agg(gift_number || '=' || gift_name, '|' order by gift_number desc) into names from public.raffle_gifts where session_id = sid;
  assert names = '15=Women''s 3-piece|14=Women''s 3-piece|13=Shirt + Pant Pices|12=Shirt + Pant Pices|11=Gift voucher|10=Gift voucher|9=Gift voucher|8=Gift voucher|7=Gold Nosepain|6=Gold Nosepain|5=Gold Nosepain|4=Suit Pieces|3=Suit Pieces|2=Wrist watch|1=Android mobile', names;
  sid2 := public.raffle_create_session('Defaults rehearsal', 15, true, null);
  assert (select gift_name from public.raffle_gifts where session_id = sid2 and gift_number = 1) = 'Android mobile';
  -- changing the gift count re-applies defaults
  perform public.raffle_update_session(sid, '{"total_gifts": 10}');
  assert (select count(*) from public.raffle_gifts where session_id = sid) = 10
     and (select gift_name from public.raffle_gifts where session_id = sid and gift_number = 10) = 'Gift voucher';
  -- admin edits defaults
  perform public.raffle_set_default_gifts('[{"gift_number":1,"gift_name":"Android mobile"},{"gift_number":2,"gift_name":"Test"}]');
  assert (select jsonb_array_length(default_gifts) from public.campaign_settings) = 2;
  -- restore
  update public.campaign_settings set default_gifts = (select jsonb_agg(jsonb_build_object('gift_number', g, 'gift_name',
     case when g = 1 then 'Android mobile' when g = 2 then 'Wrist watch' when g in (3,4) then 'Suit Pieces' when g between 5 and 7 then 'Gold Nosepain'
          when g between 8 and 11 then 'Gift voucher' when g in (12,13) then 'Shirt + Pant Pices' else 'Women''s 3-piece' end)) from generate_series(1,15) g);
  perform public.t_ok('default gifts: stored list prefills new production + rehearsal sessions; editable by operator');
end $$;
reset role;
