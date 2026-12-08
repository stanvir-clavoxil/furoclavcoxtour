-- =====================================================================
-- Furoclav Celebration 2026 — 08: admin roles, employee photos, Grand Raffle Draw
-- ADDITIVE ONLY: no employee or submission rows are modified.
--   * admin roles: super_admin, campaign_admin, raffle_operator,
--     gift_coordinator, viewer   (legacy 'admin' → 'campaign_admin')
--   * employee_photos + private bucket employee-photos
--   * raffle_* tables, server-side CSPRNG draw engine, rehearsal mode
--   * raffle-gifts bucket, realtime publication for live state
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. Admin roles
-- ---------------------------------------------------------------------
alter table public.admin_profiles drop constraint if exists admin_profiles_role_check;
update public.admin_profiles set role = 'campaign_admin' where role = 'admin';
alter table public.admin_profiles add constraint admin_profiles_role_check
  check (role in ('super_admin','campaign_admin','raffle_operator','gift_coordinator','viewer'));
alter table public.admin_profiles alter column role set default 'viewer';

create or replace function public.admin_role()
returns text language sql stable security definer set search_path = '' as $$
  select a.role from public.admin_profiles a where a.user_id = auth.uid() and a.is_active;
$$;

create or replace function public.has_admin_role(p_roles text[])
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.admin_profiles a
                 where a.user_id = auth.uid() and a.is_active and a.role = any(p_roles));
$$;

-- campaign data writers (employees, sizes, photos, settings, reports)
create or replace function public.is_admin_writer()
returns boolean language sql stable security definer set search_path = '' as $$
  select public.has_admin_role(array['super_admin','campaign_admin']);
$$;

create or replace function public.is_raffle_operator()
returns boolean language sql stable security definer set search_path = '' as $$
  select public.has_admin_role(array['super_admin','raffle_operator']);
$$;

create or replace function public.is_gift_coordinator()
returns boolean language sql stable security definer set search_path = '' as $$
  select public.has_admin_role(array['super_admin','raffle_operator','gift_coordinator']);
$$;

-- ---------------------------------------------------------------------
-- 2. Campaign settings additions
-- ---------------------------------------------------------------------
alter table public.campaign_settings add column if not exists photo_upload_enabled boolean not null default true;
alter table public.campaign_settings add column if not exists allow_photo_update   boolean not null default true;
alter table public.campaign_settings add column if not exists logo_url             text;

-- ---------------------------------------------------------------------
-- 3. Employee photos
-- ---------------------------------------------------------------------
create table if not exists public.employee_photos (
  id                uuid primary key default gen_random_uuid(),
  employee_id       uuid not null references public.employees(id) on delete cascade,
  storage_path      text not null,
  original_filename text,
  photo_status      text not null default 'active',
  upload_source     text not null,
  uploaded_by       uuid,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  constraint employee_photos_status_check check (photo_status in ('active','replaced','removed')),
  constraint employee_photos_source_check check (upload_source in ('employee','admin','admin_bulk')),
  constraint employee_photos_path_check   check (storage_path ~ '^emp/[0-9a-f-]{36}/[A-Za-z0-9._-]{1,80}$')
);
create unique index if not exists employee_photos_one_active on public.employee_photos (employee_id) where photo_status = 'active';
create index if not exists employee_photos_employee_idx on public.employee_photos (employee_id);

alter table public.employee_photos enable row level security;
drop policy if exists employee_photos_admin_select on public.employee_photos;
create policy employee_photos_admin_select on public.employee_photos for select to authenticated using ((select public.is_admin()));

-- internal: make p_path the active photo of an employee; returns the replaced paths
create or replace function public.set_employee_photo_internal(p_employee_id uuid, p_path text, p_filename text, p_source text, p_actor uuid)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare
  v_old jsonb;
begin
  if p_path is null or p_path not like 'emp/' || p_employee_id::text || '/%' then
    raise exception 'invalid_path' using errcode = '22023';
  end if;
  select coalesce(jsonb_agg(storage_path), '[]'::jsonb) into v_old
    from public.employee_photos where employee_id = p_employee_id and photo_status = 'active';
  update public.employee_photos set photo_status = 'replaced', updated_at = now()
   where employee_id = p_employee_id and photo_status = 'active';
  insert into public.employee_photos (employee_id, storage_path, original_filename, photo_status, upload_source, uploaded_by)
  values (p_employee_id, p_path, left(p_filename, 200), 'active', p_source, p_actor);
  insert into public.audit_logs (actor_id, actor_type, employee_id, action_type, new_value)
  values (p_actor, case when p_source = 'employee' then 'employee' else 'admin' end, p_employee_id,
          case when jsonb_array_length(v_old) > 0 then 'photo_replaced' else 'photo_uploaded' end,
          jsonb_build_object('source', p_source, 'filename', left(p_filename, 200)));
  return jsonb_build_object('status', 'ok', 'replaced_paths', v_old);
end;
$$;

-- service role (edge function) only: verify the employee for a self-service upload
create or replace function public.photo_verify_employee(p_role text, p_code text, p_pin text, p_client_ip text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare
  s public.campaign_settings;
  r record;
  v_has boolean;
begin
  select * into s from public.campaign_settings limit 1;
  if not public.hit_rate_limit('photo:' || coalesce(p_client_ip, 'unknown'), 20, 600) then
    return jsonb_build_object('status', 'rate_limited');
  end if;
  select * into r from public.resolve_employee(p_role, p_code, p_pin, coalesce(p_client_ip, 'unknown'), 'pin');
  if r.status <> 'ok' then return jsonb_build_object('status', r.status); end if;
  select exists (select 1 from public.employee_photos p where p.employee_id = r.employee_id and p.photo_status = 'active') into v_has;
  return jsonb_build_object('status', 'ok', 'employee_id', r.employee_id, 'has_photo', v_has,
                            'can_upload', s.photo_upload_enabled and (not v_has or s.allow_photo_update));
end;
$$;

create or replace function public.photo_register_employee_upload(p_employee_id uuid, p_path text, p_filename text)
returns jsonb language sql volatile security definer set search_path = '' as $$
  select public.set_employee_photo_internal(p_employee_id, p_path, p_filename, 'employee', null);
$$;

create or replace function public.photo_current_path(p_employee_id uuid)
returns text language sql stable security definer set search_path = '' as $$
  select storage_path from public.employee_photos where employee_id = p_employee_id and photo_status = 'active' limit 1;
$$;

-- admin: register an uploaded photo (object already in storage via the admin's own session)
create or replace function public.admin_set_employee_photo(p_employee_id uuid, p_path text, p_filename text, p_bulk boolean default false)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
begin
  perform public.require_admin_writer();
  if not exists (select 1 from public.employees where id = p_employee_id) then
    return jsonb_build_object('status', 'not_found');
  end if;
  return public.set_employee_photo_internal(p_employee_id, p_path, p_filename,
           case when p_bulk then 'admin_bulk' else 'admin' end, auth.uid());
end;
$$;

create or replace function public.admin_remove_employee_photo(p_employee_id uuid)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_paths jsonb;
begin
  perform public.require_admin_writer();
  select coalesce(jsonb_agg(storage_path), '[]'::jsonb) into v_paths
    from public.employee_photos where employee_id = p_employee_id and photo_status in ('active','replaced');
  update public.employee_photos set photo_status = 'removed', updated_at = now()
   where employee_id = p_employee_id and photo_status in ('active','replaced');
  insert into public.audit_logs (actor_id, actor_type, employee_id, action_type, new_value)
  values (auth.uid(), 'admin', p_employee_id, 'photo_removed', jsonb_build_object('objects', jsonb_array_length(v_paths)));
  return jsonb_build_object('status', 'ok', 'removed_paths', v_paths);
end;
$$;

-- Reporting view: append photo columns to the master view (column order kept)
create or replace view public.v_employee_master with (security_invoker = true) as
select e.id, e.employee_code, e.full_name, e.designation, e.region_name, e.is_active,
       e.created_at, e.updated_at,
       t.size, t.submission_status, t.submitted_at, t.updated_at as size_updated_at,
       case when t.id is null then 'Pending' else 'Submitted' end as status,
       (p.id is not null) as has_photo,
       p.created_at       as photo_uploaded_at,
       p.upload_source    as photo_source
  from public.employees e
  left join public.tshirt_submissions t on t.employee_id = e.id
  left join public.employee_photos p on p.employee_id = e.id and p.photo_status = 'active';

-- Public lookup: same contract + photo flags
create or replace function public.lookup_employee(p_role text, p_code text, p_pin text default null, p_client_ip text default null)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare
  s      public.campaign_settings;
  r      record;
  v_emp  public.employees;
  v_sub  public.tshirt_submissions;
  v_win  text;
  v_has  boolean;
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
  select exists (select 1 from public.employee_photos p where p.employee_id = r.employee_id and p.photo_status = 'active') into v_has;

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
    'can_update',        (v_sub.id is not null and s.allow_size_update and r.verified),
    'has_photo',         case when r.verified then v_has else null end,
    'photo_upload_enabled', (s.photo_upload_enabled and r.verified),
    'can_update_photo',  (r.verified and s.photo_upload_enabled and (not v_has or s.allow_photo_update))
  );
end;
$$;

-- ---------------------------------------------------------------------
-- 4. Grand Raffle Draw — tables
-- ---------------------------------------------------------------------
create table if not exists public.raffle_sessions (
  id                         uuid primary key default gen_random_uuid(),
  session_name               text not null,
  total_gifts                integer not null default 15,
  status                     text not null default 'draft',
  is_rehearsal               boolean not null default false,
  eligibility_rules          jsonb not null default '{"mode":"all"}'::jsonb,
  eligible_participant_count integer,
  current_gift_number        integer,
  animation_duration         integer not null default 6,
  sound_enabled              boolean not null default true,
  slideshow_seconds          integer not null default 5,
  created_by                 uuid,
  created_at                 timestamptz not null default now(),
  started_at                 timestamptz,
  completed_at               timestamptz,
  updated_at                 timestamptz not null default now(),
  constraint raffle_sessions_status_check check (status in ('draft','ready','live','paused','completed','cancelled')),
  constraint raffle_sessions_gifts_check  check (total_gifts between 1 and 50),
  constraint raffle_sessions_anim_check   check (animation_duration between 3 and 20),
  constraint raffle_sessions_slide_check  check (slideshow_seconds between 2 and 60),
  constraint raffle_sessions_name_check   check (char_length(btrim(session_name)) between 1 and 120)
);
-- at most one production session running at a time
create unique index if not exists raffle_one_running_production on public.raffle_sessions ((true))
  where not is_rehearsal and status in ('live','paused');

create table if not exists public.raffle_gifts (
  id               uuid primary key default gen_random_uuid(),
  session_id       uuid not null references public.raffle_sessions(id) on delete cascade,
  gift_number      integer not null,
  gift_name        text not null,
  gift_description text,
  gift_image_url   text,
  gift_value       text,
  draw_order       integer not null,
  special_reveal   text not null default 'standard',
  status           text not null default 'pending',
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  constraint raffle_gifts_unique unique (session_id, gift_number),
  constraint raffle_gifts_status_check  check (status in ('pending','selected','completed')),
  constraint raffle_gifts_special_check check (special_reveal in ('standard','top3','grand'))
);

create table if not exists public.raffle_participants (
  id                     uuid primary key default gen_random_uuid(),
  session_id             uuid not null references public.raffle_sessions(id) on delete cascade,
  employee_id            uuid references public.employees(id) on delete set null,
  employee_code_snapshot text not null,
  full_name_snapshot     text not null,
  designation_snapshot   text not null,
  region_name_snapshot   text not null,
  eligibility_status     text not null default 'eligible',
  exclusion_reason       text,
  attendance_status      text not null default 'not_tracked',
  is_fictional           boolean not null default false,
  created_at             timestamptz not null default now(),
  constraint raffle_participants_unique unique (session_id, designation_snapshot, employee_code_snapshot),
  constraint raffle_participants_status_check check (eligibility_status in ('eligible','excluded'))
);
create index if not exists raffle_participants_session_idx on public.raffle_participants (session_id, eligibility_status);

create table if not exists public.raffle_winners (
  id                       uuid primary key default gen_random_uuid(),
  session_id               uuid not null references public.raffle_sessions(id) on delete cascade,
  gift_id                  uuid not null references public.raffle_gifts(id) on delete cascade,
  participant_id           uuid not null references public.raffle_participants(id) on delete cascade,
  employee_id              uuid,
  gift_number              integer not null,
  draw_attempt             integer not null default 1,
  winner_status            text not null default 'selected',
  selected_at              timestamptz not null default now(),
  selected_by              uuid,
  confirmed_at             timestamptz,
  confirmed_by             uuid,
  voided_at                timestamptz,
  voided_by                uuid,
  void_reason              text,
  gift_collection_status   text not null default 'not_applicable',
  collected_at             timestamptz,
  collected_by             uuid,
  eligible_candidate_count integer not null,
  random_algorithm         text not null,
  idempotency_key          text,
  constraint raffle_winners_status_check check (winner_status in ('selected','confirmed','voided')),
  constraint raffle_winners_collect_check check (gift_collection_status in ('not_applicable','pending','collected')),
  -- one win per participant per session (a voided winner is never re-drawn either)
  constraint raffle_winners_one_per_participant unique (session_id, participant_id)
);
-- one active winner per gift
create unique index if not exists raffle_winners_one_active_per_gift on public.raffle_winners (gift_id)
  where winner_status in ('selected','confirmed');
create unique index if not exists raffle_winners_idem on public.raffle_winners (session_id, idempotency_key)
  where idempotency_key is not null;
create index if not exists raffle_winners_session_idx on public.raffle_winners (session_id, gift_number);

create table if not exists public.raffle_live_state (
  session_id           uuid primary key references public.raffle_sessions(id) on delete cascade,
  current_gift_number  integer,
  current_stage        text not null default 'session_open',
  current_winner_id    uuid,
  presentation_payload jsonb not null default '{}'::jsonb,
  state_version        bigint not null default 1,
  animation_started_at timestamptz,
  updated_at           timestamptz not null default now()
);

create table if not exists public.raffle_audit_logs (
  id                       uuid primary key default gen_random_uuid(),
  session_id               uuid references public.raffle_sessions(id) on delete cascade,
  gift_id                  uuid,
  winner_id                uuid,
  action_type              text not null,
  actor_id                 uuid,
  previous_value           jsonb,
  new_value                jsonb,
  reason                   text,
  eligible_candidate_count integer,
  algorithm_version        text,
  created_at               timestamptz not null default now()
);
create index if not exists raffle_audit_session_idx on public.raffle_audit_logs (session_id, created_at);

-- production sessions that have started can never be deleted
create or replace function public.raffle_protect_sessions()
returns trigger language plpgsql set search_path = '' as $$
begin
  if not old.is_rehearsal and (old.started_at is not null or old.status in ('live','paused','completed')) then
    raise exception 'production_session_protected' using errcode = '42501';
  end if;
  return old;
end;
$$;
drop trigger if exists trg_raffle_protect_sessions on public.raffle_sessions;
create trigger trg_raffle_protect_sessions before delete on public.raffle_sessions
  for each row execute function public.raffle_protect_sessions();

alter table public.raffle_sessions     enable row level security;
alter table public.raffle_gifts        enable row level security;
alter table public.raffle_participants enable row level security;
alter table public.raffle_winners      enable row level security;
alter table public.raffle_live_state   enable row level security;
alter table public.raffle_audit_logs   enable row level security;

do $$
declare t text;
begin
  foreach t in array array['raffle_sessions','raffle_gifts','raffle_participants','raffle_winners','raffle_live_state','raffle_audit_logs'] loop
    execute format('drop policy if exists %I on public.%I', t || '_admin_select', t);
    execute format('create policy %I on public.%I for select to authenticated using ((select public.is_admin()))', t || '_admin_select', t);
  end loop;
end $$;

-- ---------------------------------------------------------------------
-- 5. Raffle engine helpers
-- ---------------------------------------------------------------------
create or replace function public.raffle_require(p_kind text)
returns void language plpgsql stable security definer set search_path = '' as $$
begin
  if (p_kind = 'operator' and not public.is_raffle_operator())
     or (p_kind = 'gift' and not public.is_gift_coordinator())
     or (p_kind = 'viewer' and not public.is_admin()) then
    raise exception 'not_authorized' using errcode = '42501';
  end if;
end;
$$;

-- Uniform integer in [0, n) from the OS CSPRNG (pgcrypto gen_random_bytes),
-- 32-bit draws with rejection sampling → no modulo bias.
create or replace function public.raffle_random_index(n integer)
returns integer language plpgsql volatile set search_path = '' as $$
declare
  v_range bigint := 4294967296;
  v_limit bigint;
  v_r     bigint;
  v_b     bytea;
begin
  if n is null or n < 1 then raise exception 'invalid_range'; end if;
  v_limit := v_range - (v_range % n);
  loop
    v_b := extensions.gen_random_bytes(4);
    v_r := (get_byte(v_b,0)::bigint << 24) | (get_byte(v_b,1)::bigint << 16) | (get_byte(v_b,2)::bigint << 8) | get_byte(v_b,3)::bigint;
    exit when v_r < v_limit;
  end loop;
  return (v_r % n)::integer;
end;
$$;

create or replace function public.raffle_log(p_session uuid, p_gift uuid, p_winner uuid, p_action text, p_prev jsonb, p_new jsonb,
                                             p_reason text default null, p_count integer default null, p_algo text default null)
returns void language sql volatile security definer set search_path = '' as $$
  insert into public.raffle_audit_logs (session_id, gift_id, winner_id, action_type, actor_id, previous_value, new_value, reason, eligible_candidate_count, algorithm_version)
  values (p_session, p_gift, p_winner, p_action, auth.uid(), p_prev, p_new, p_reason, p_count, p_algo);
$$;

create or replace function public.raffle_next_gift(p_session uuid)
returns integer language sql stable security definer set search_path = '' as $$
  select max(gift_number) from public.raffle_gifts where session_id = p_session and status = 'pending';
$$;

create or replace function public.raffle_reset_gifts(p_session uuid, p_total integer)
returns void language plpgsql volatile security definer set search_path = '' as $$
begin
  delete from public.raffle_gifts where session_id = p_session;
  insert into public.raffle_gifts (session_id, gift_number, gift_name, draw_order, special_reveal)
  select p_session, g,
         case when g = 1 then 'Grand Prize' else 'Gift No. ' || g end,
         p_total - g + 1,
         case when g = 1 then 'grand' when g <= 3 then 'top3' else 'standard' end
    from generate_series(1, p_total) g;
end;
$$;

-- bump the presentation state (every change increments state_version)
create or replace function public.raffle_set_live(p_session uuid, p_stage text, p_winner uuid, p_payload jsonb, p_restart_animation boolean)
returns public.raffle_live_state language plpgsql volatile security definer set search_path = '' as $$
declare v public.raffle_live_state;
begin
  update public.raffle_live_state l
     set current_stage        = coalesce(p_stage, l.current_stage),
         current_winner_id    = case when p_stage is null then l.current_winner_id else p_winner end,
         current_gift_number  = (select s.current_gift_number from public.raffle_sessions s where s.id = p_session),
         presentation_payload = case when p_payload is null then l.presentation_payload else l.presentation_payload || p_payload end,
         state_version        = l.state_version + 1,
         animation_started_at = case when p_restart_animation then now() else l.animation_started_at end,
         updated_at           = now()
   where l.session_id = p_session
  returning * into v;
  return v;
end;
$$;

-- eligible employees for a rule set
--   rules: { regions:[..], designations:[..], submitted_only:bool,
--            include:[ "PSO:47", ... ]   (manual / uploaded / attendance list; empty = everyone),
--            exclude:[ "DSM:13", ... ] }
create or replace function public.raffle_eligible_employees(p_rules jsonb)
returns table (employee_id uuid, employee_code text, full_name text, designation text, region_name text)
language sql stable security definer set search_path = '' as $$
  with r as (
    select coalesce(array(select jsonb_array_elements_text(p_rules->'regions')), '{}')       as regions,
           coalesce(array(select upper(jsonb_array_elements_text(p_rules->'designations'))), '{}') as designations,
           coalesce((p_rules->>'submitted_only')::boolean, false)                                 as submitted_only,
           coalesce(array(select upper(btrim(jsonb_array_elements_text(p_rules->'include')))), '{}') as incl,
           coalesce(array(select upper(btrim(jsonb_array_elements_text(p_rules->'exclude')))), '{}') as excl
  )
  select e.id, e.employee_code, e.full_name, e.designation, e.region_name
    from public.employees e, r
   where e.is_active
     and (cardinality(r.regions) = 0 or e.region_name = any(r.regions))
     and (cardinality(r.designations) = 0 or e.designation = any(r.designations))
     and (not r.submitted_only or exists (select 1 from public.tshirt_submissions t where t.employee_id = e.id))
     and (cardinality(r.incl) = 0 or upper(e.designation || ':' || e.employee_code) = any(r.incl))
     and not (upper(e.designation || ':' || e.employee_code) = any(r.excl));
$$;

-- ---------------------------------------------------------------------
-- 6. Raffle RPCs (admin)
-- ---------------------------------------------------------------------
create or replace function public.raffle_preview_participants(p_rules jsonb)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v jsonb;
begin
  perform public.raffle_require('viewer');
  with el as (
    select x.*, exists (select 1 from public.employee_photos p where p.employee_id = x.employee_id and p.photo_status = 'active') as has_photo
      from public.raffle_eligible_employees(p_rules) x
  ), tot as (select count(*)::int n from public.employees where is_active)
  select jsonb_build_object(
    'total_employees', (select n from tot),
    'eligible',        (select count(*) from el),
    'excluded',        (select n from tot) - (select count(*) from el),
    'by_region',       (select coalesce(jsonb_agg(jsonb_build_object('region', region_name, 'count', c) order by region_name), '[]')
                          from (select region_name, count(*) c from el group by 1) z),
    'by_designation',  (select coalesce(jsonb_agg(jsonb_build_object('designation', designation, 'count', c) order by designation), '[]')
                          from (select designation, count(*) c from el group by 1) z),
    'with_photo',      (select count(*) from el where has_photo),
    'without_photo',   (select count(*) from el where not has_photo),
    'unmatched_list_entries',
                       (select coalesce(jsonb_agg(i), '[]')
                          from (select upper(btrim(jsonb_array_elements_text(coalesce(p_rules->'include','[]'::jsonb)))) i) z
                         where not exists (select 1 from public.employees e where upper(e.designation || ':' || e.employee_code) = z.i and e.is_active))
  ) into v;
  return v;
end;
$$;

create or replace function public.raffle_create_session(p_name text, p_total_gifts integer default 15, p_is_rehearsal boolean default false, p_rules jsonb default null)
returns uuid language plpgsql volatile security definer set search_path = '' as $$
declare v_id uuid;
begin
  perform public.raffle_require('operator');
  insert into public.raffle_sessions (session_name, total_gifts, is_rehearsal, eligibility_rules, created_by)
  values (btrim(p_name), coalesce(p_total_gifts, 15), coalesce(p_is_rehearsal, false),
          coalesce(p_rules, case when p_is_rehearsal then '{"mode":"rehearsal","fictional_count":40}'::jsonb else '{"mode":"all"}'::jsonb end),
          auth.uid())
  returning id into v_id;
  perform public.raffle_reset_gifts(v_id, coalesce(p_total_gifts, 15));
  insert into public.raffle_live_state (session_id, current_stage) values (v_id, 'session_open');
  perform public.raffle_log(v_id, null, null, 'session_created', null,
          jsonb_build_object('name', p_name, 'total_gifts', p_total_gifts, 'rehearsal', p_is_rehearsal), null, null, null);
  return v_id;
end;
$$;

create or replace function public.raffle_update_session(p_session uuid, p_patch jsonb)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare s public.raffle_sessions;
begin
  perform public.raffle_require('operator');
  select * into s from public.raffle_sessions where id = p_session for update;
  if s.id is null then return jsonb_build_object('status', 'not_found'); end if;
  if s.status in ('completed','cancelled') then return jsonb_build_object('status', 'session_closed'); end if;
  if s.status not in ('draft','ready') and (p_patch ? 'total_gifts' or p_patch ? 'eligibility_rules') then
    return jsonb_build_object('status', 'session_locked');
  end if;
  update public.raffle_sessions set
     session_name       = coalesce(nullif(btrim(p_patch->>'session_name'), ''), session_name),
     eligibility_rules  = coalesce(p_patch->'eligibility_rules', eligibility_rules),
     animation_duration = coalesce((p_patch->>'animation_duration')::int, animation_duration),
     sound_enabled      = coalesce((p_patch->>'sound_enabled')::boolean, sound_enabled),
     slideshow_seconds  = coalesce((p_patch->>'slideshow_seconds')::int, slideshow_seconds),
     total_gifts        = coalesce((p_patch->>'total_gifts')::int, total_gifts),
     status             = case when s.status = 'ready' and (p_patch ? 'total_gifts' or p_patch ? 'eligibility_rules') then 'draft' else status end,
     updated_at         = now()
   where id = p_session;
  if p_patch ? 'total_gifts' and (p_patch->>'total_gifts')::int <> s.total_gifts then
    perform public.raffle_reset_gifts(p_session, (p_patch->>'total_gifts')::int);
  end if;
  if p_patch ? 'animation_duration' or p_patch ? 'sound_enabled' or p_patch ? 'slideshow_seconds' then
    perform public.raffle_set_live(p_session, null, null, jsonb_strip_nulls(jsonb_build_object(
      'animation_duration', (p_patch->>'animation_duration')::int,
      'sound_enabled', (p_patch->>'sound_enabled')::boolean,
      'slideshow_seconds', (p_patch->>'slideshow_seconds')::int)), false);
  end if;
  perform public.raffle_log(p_session, null, null, 'session_updated', to_jsonb(s) - 'eligibility_rules', p_patch, null, null, null);
  return jsonb_build_object('status', 'ok');
end;
$$;

create or replace function public.raffle_update_gift(p_gift uuid, p_patch jsonb)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare g public.raffle_gifts; s public.raffle_sessions;
begin
  perform public.raffle_require('operator');
  select * into g from public.raffle_gifts where id = p_gift for update;
  if g.id is null then return jsonb_build_object('status', 'not_found'); end if;
  select * into s from public.raffle_sessions where id = g.session_id;
  if s.status in ('completed','cancelled') then return jsonb_build_object('status', 'session_closed'); end if;
  if g.status <> 'pending' then return jsonb_build_object('status', 'gift_locked'); end if;
  if p_patch ? 'gift_name' and char_length(btrim(p_patch->>'gift_name')) not between 1 and 120 then
    return jsonb_build_object('status', 'invalid_name');
  end if;
  update public.raffle_gifts set
     gift_name        = coalesce(nullif(btrim(p_patch->>'gift_name'), ''), gift_name),
     gift_description = case when p_patch ? 'gift_description' then nullif(left(btrim(p_patch->>'gift_description'), 500), '') else gift_description end,
     gift_image_url   = case when p_patch ? 'gift_image_url' then nullif(btrim(p_patch->>'gift_image_url'), '') else gift_image_url end,
     gift_value       = case when p_patch ? 'gift_value' then nullif(left(btrim(p_patch->>'gift_value'), 60), '') else gift_value end,
     special_reveal   = coalesce(p_patch->>'special_reveal', special_reveal),
     updated_at       = now()
   where id = p_gift;
  perform public.raffle_log(g.session_id, g.id, null, 'gift_updated', to_jsonb(g), p_patch, null, null, null);
  return jsonb_build_object('status', 'ok');
end;
$$;

create or replace function public.raffle_set_ready(p_session uuid)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare s public.raffle_sessions; v_n int;
begin
  perform public.raffle_require('operator');
  select * into s from public.raffle_sessions where id = p_session for update;
  if s.id is null then return jsonb_build_object('status', 'not_found'); end if;
  if s.status not in ('draft','ready') then return jsonb_build_object('status', 'session_locked'); end if;
  if s.is_rehearsal then v_n := coalesce((s.eligibility_rules->>'fictional_count')::int, 40);
  else select count(*) into v_n from public.raffle_eligible_employees(s.eligibility_rules); end if;
  if v_n < s.total_gifts then
    return jsonb_build_object('status', 'not_enough_participants', 'eligible', v_n, 'total_gifts', s.total_gifts);
  end if;
  update public.raffle_sessions set status = 'ready', eligible_participant_count = v_n, updated_at = now() where id = p_session;
  perform public.raffle_log(p_session, null, null, 'session_ready', null, jsonb_build_object('eligible', v_n), null, v_n, null);
  return jsonb_build_object('status', 'ok', 'eligible', v_n);
end;
$$;

create or replace function public.raffle_start_session(p_session uuid)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare s public.raffle_sessions; v_n int; v_fict int;
begin
  perform public.raffle_require('operator');
  select * into s from public.raffle_sessions where id = p_session for update;
  if s.id is null then return jsonb_build_object('status', 'not_found'); end if;
  if s.status in ('live','paused') then return jsonb_build_object('status', 'ok', 'already_started', true); end if;
  if s.status not in ('draft','ready') then return jsonb_build_object('status', 'session_locked'); end if;
  if not s.is_rehearsal and exists (select 1 from public.raffle_sessions x where not x.is_rehearsal and x.status in ('live','paused')) then
    return jsonb_build_object('status', 'another_session_running');
  end if;

  delete from public.raffle_participants where session_id = p_session;
  if s.is_rehearsal then
    v_fict := least(greatest(coalesce((s.eligibility_rules->>'fictional_count')::int, 40), s.total_gifts), 500);
    insert into public.raffle_participants (session_id, employee_id, employee_code_snapshot, full_name_snapshot,
                                            designation_snapshot, region_name_snapshot, is_fictional)
    select p_session, null, 'R' || lpad(g::text, 3, '0'), 'Rehearsal Participant ' || lpad(g::text, 2, '0'),
           case when g % 4 = 0 then 'DSM' else 'PSO' end,
           'REHEARSAL REGION ' || chr(65 + (g % 5)), true
      from generate_series(1, v_fict) g;
  else
    insert into public.raffle_participants (session_id, employee_id, employee_code_snapshot, full_name_snapshot,
                                            designation_snapshot, region_name_snapshot)
    select p_session, x.employee_id, x.employee_code, x.full_name, x.designation, x.region_name
      from public.raffle_eligible_employees(s.eligibility_rules) x;
  end if;
  select count(*) into v_n from public.raffle_participants where session_id = p_session and eligibility_status = 'eligible';
  if v_n < s.total_gifts then
    raise exception 'not_enough_participants' using errcode = 'P0001';
  end if;

  update public.raffle_sessions
     set status = 'live', started_at = now(), eligible_participant_count = v_n,
         current_gift_number = public.raffle_next_gift(p_session), updated_at = now()
   where id = p_session;
  perform public.raffle_set_live(p_session, 'session_open', null,
          jsonb_build_object('animation_duration', s.animation_duration, 'sound_enabled', s.sound_enabled,
                             'slideshow_seconds', s.slideshow_seconds, 'show_photo', true, 'show_details', true), false);
  perform public.raffle_log(p_session, null, null, 'session_started', null, jsonb_build_object('participants', v_n), null, v_n, null);
  return jsonb_build_object('status', 'ok', 'participants', v_n);
end;
$$;

create or replace function public.raffle_winner_payload(p_winner uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'winner_id', w.id, 'gift_id', g.id, 'gift_number', g.gift_number, 'gift_name', g.gift_name,
    'gift_description', g.gift_description, 'gift_image_url', g.gift_image_url, 'special_reveal', g.special_reveal,
    'draw_attempt', w.draw_attempt, 'winner_status', w.winner_status,
    'full_name', p.full_name_snapshot, 'designation', p.designation_snapshot,
    'employee_code', p.employee_code_snapshot, 'region_name', p.region_name_snapshot,
    'is_fictional', p.is_fictional,
    'photo_path', case when p.employee_id is null then null else public.photo_current_path(p.employee_id) end,
    'candidate_count', w.eligible_candidate_count, 'selected_at', w.selected_at)
  from public.raffle_winners w
  join public.raffle_gifts g on g.id = w.gift_id
  join public.raffle_participants p on p.id = w.participant_id
  where w.id = p_winner;
$$;

create or replace function public.raffle_draw(p_session uuid, p_gift_number integer, p_idempotency_key text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare
  s      public.raffle_sessions;
  g      public.raffle_gifts;
  v_w    uuid;
  v_n    int;
  v_k    int;
  v_pid  uuid;
  v_emp  uuid;
  v_att  int;
  v_next int;
  v_algo constant text := 'pgcrypto-gen_random_bytes-u32-rejection-v1';
begin
  perform public.raffle_require('operator');
  if p_idempotency_key is null or char_length(p_idempotency_key) not between 8 and 100 then
    return jsonb_build_object('status', 'idempotency_key_required');
  end if;
  -- serialise every draw of this session
  select * into s from public.raffle_sessions where id = p_session for update;
  if s.id is null then return jsonb_build_object('status', 'not_found'); end if;

  -- idempotent replay of the same request
  select id into v_w from public.raffle_winners where session_id = p_session and idempotency_key = p_idempotency_key;
  if v_w is not null then
    return jsonb_build_object('status', 'ok', 'replayed', true, 'winner', public.raffle_winner_payload(v_w));
  end if;

  if s.status = 'paused' then return jsonb_build_object('status', 'session_paused'); end if;
  if s.status <> 'live' then return jsonb_build_object('status', 'session_not_live'); end if;

  select * into g from public.raffle_gifts where session_id = p_session and gift_number = p_gift_number for update;
  if g.id is null then return jsonb_build_object('status', 'gift_not_found'); end if;

  -- an active winner already exists for this gift → return it, never draw twice
  select id into v_w from public.raffle_winners where gift_id = g.id and winner_status in ('selected','confirmed');
  if v_w is not null then
    return jsonb_build_object('status', 'already_drawn', 'winner', public.raffle_winner_payload(v_w));
  end if;
  if exists (select 1 from public.raffle_gifts x where x.session_id = p_session and x.status = 'selected') then
    return jsonb_build_object('status', 'awaiting_confirmation');
  end if;
  v_next := public.raffle_next_gift(p_session);
  if v_next is null or v_next <> p_gift_number then
    return jsonb_build_object('status', 'not_next_gift', 'next_gift', v_next);
  end if;

  select count(*) into v_n
    from public.raffle_participants p
   where p.session_id = p_session and p.eligibility_status = 'eligible'
     and not exists (select 1 from public.raffle_winners w where w.session_id = p_session and w.participant_id = p.id);
  if v_n = 0 then return jsonb_build_object('status', 'no_candidates'); end if;

  v_k := public.raffle_random_index(v_n);
  select p.id, p.employee_id into v_pid, v_emp
    from public.raffle_participants p
   where p.session_id = p_session and p.eligibility_status = 'eligible'
     and not exists (select 1 from public.raffle_winners w where w.session_id = p_session and w.participant_id = p.id)
   order by p.id
  offset v_k limit 1;

  select count(*) + 1 into v_att from public.raffle_winners where gift_id = g.id;
  insert into public.raffle_winners (session_id, gift_id, participant_id, employee_id, gift_number, draw_attempt,
                                     winner_status, selected_by, eligible_candidate_count, random_algorithm, idempotency_key)
  values (p_session, g.id, v_pid, v_emp, g.gift_number, v_att, 'selected', auth.uid(), v_n, v_algo, p_idempotency_key)
  returning id into v_w;

  update public.raffle_gifts set status = 'selected', updated_at = now() where id = g.id;
  update public.raffle_sessions set current_gift_number = g.gift_number, updated_at = now() where id = p_session;
  perform public.raffle_set_live(p_session, 'draw', v_w,
          jsonb_build_object('winner', public.raffle_winner_payload(v_w), 'all_done', false), true);
  perform public.raffle_log(p_session, g.id, v_w, 'winner_selected', null,
          jsonb_build_object('gift_number', g.gift_number, 'draw_attempt', v_att, 'participant_id', v_pid), null, v_n, v_algo);
  return jsonb_build_object('status', 'ok', 'winner', public.raffle_winner_payload(v_w));
end;
$$;

create or replace function public.raffle_confirm_winner(p_winner uuid)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare w public.raffle_winners; s public.raffle_sessions; v_next int;
begin
  perform public.raffle_require('operator');
  select * into w from public.raffle_winners where id = p_winner;
  if w.id is null then return jsonb_build_object('status', 'not_found'); end if;
  select * into s from public.raffle_sessions where id = w.session_id for update;
  select * into w from public.raffle_winners where id = p_winner for update;
  if w.winner_status = 'confirmed' then return jsonb_build_object('status', 'ok', 'already_confirmed', true); end if;
  if w.winner_status <> 'selected' then return jsonb_build_object('status', 'winner_voided'); end if;
  if s.status <> 'live' then return jsonb_build_object('status', 'session_not_live'); end if;
  update public.raffle_winners
     set winner_status = 'confirmed', confirmed_at = now(), confirmed_by = auth.uid(), gift_collection_status = 'pending'
   where id = p_winner;
  update public.raffle_gifts set status = 'completed', updated_at = now() where id = w.gift_id;
  v_next := public.raffle_next_gift(w.session_id);
  update public.raffle_sessions set current_gift_number = v_next, updated_at = now() where id = w.session_id;
  perform public.raffle_set_live(w.session_id, 'confirmed', p_winner,
          jsonb_build_object('winner', public.raffle_winner_payload(p_winner), 'next_gift', v_next, 'all_done', v_next is null), false);
  perform public.raffle_log(w.session_id, w.gift_id, p_winner, 'winner_confirmed', null,
          jsonb_build_object('gift_number', w.gift_number), null, null, null);
  return jsonb_build_object('status', 'ok', 'next_gift', v_next);
end;
$$;

create or replace function public.raffle_redraw(p_winner uuid, p_reason text, p_explanation text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare w public.raffle_winners; s public.raffle_sessions; v_reason text := lower(btrim(coalesce(p_reason, '')));
begin
  perform public.raffle_require('operator');
  if v_reason not in ('absent','declined','ineligible','unidentified') then
    return jsonb_build_object('status', 'invalid_reason');
  end if;
  if char_length(btrim(coalesce(p_explanation, ''))) < 5 then
    return jsonb_build_object('status', 'explanation_required');
  end if;
  select * into w from public.raffle_winners where id = p_winner;
  if w.id is null then return jsonb_build_object('status', 'not_found'); end if;
  select * into s from public.raffle_sessions where id = w.session_id for update;
  select * into w from public.raffle_winners where id = p_winner for update;
  if s.status <> 'live' then return jsonb_build_object('status', 'session_not_live'); end if;
  if w.winner_status not in ('selected','confirmed') then return jsonb_build_object('status', 'already_voided'); end if;
  if w.gift_collection_status = 'collected' then return jsonb_build_object('status', 'gift_already_collected'); end if;

  update public.raffle_winners
     set winner_status = 'voided', voided_at = now(), voided_by = auth.uid(),
         void_reason = v_reason || ': ' || left(btrim(p_explanation), 500), gift_collection_status = 'not_applicable'
   where id = p_winner;
  if v_reason = 'ineligible' then
    update public.raffle_participants set eligibility_status = 'excluded', exclusion_reason = left(btrim(p_explanation), 500)
     where id = w.participant_id;
  end if;
  update public.raffle_gifts set status = 'pending', updated_at = now() where id = w.gift_id;
  update public.raffle_sessions set current_gift_number = public.raffle_next_gift(w.session_id), updated_at = now() where id = w.session_id;
  perform public.raffle_set_live(w.session_id, 'redraw_pending', null,
          jsonb_build_object('voided_winner', public.raffle_winner_payload(p_winner), 'all_done', false), false);
  perform public.raffle_log(w.session_id, w.gift_id, p_winner, 'winner_voided', to_jsonb(w),
          jsonb_build_object('reason', v_reason), btrim(p_explanation), null, null);
  return jsonb_build_object('status', 'ok', 'gift_number', w.gift_number);
end;
$$;

create or replace function public.raffle_set_stage(p_session uuid, p_stage text, p_payload jsonb default null)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare l public.raffle_live_state; s public.raffle_sessions; v public.raffle_live_state;
begin
  perform public.raffle_require('operator');
  select * into s from public.raffle_sessions where id = p_session for update;
  if s.id is null then return jsonb_build_object('status', 'not_found'); end if;
  select * into l from public.raffle_live_state where session_id = p_session;
  if p_stage not in ('session_open','announce','replay','winner','slideshow','final','history','settings') then
    return jsonb_build_object('status', 'invalid_stage');
  end if;
  if p_stage = 'replay' then
    if l.current_winner_id is null then return jsonb_build_object('status', 'nothing_to_replay'); end if;
    v := public.raffle_set_live(p_session, 'draw', l.current_winner_id,
           jsonb_build_object('winner', public.raffle_winner_payload(l.current_winner_id)), true);
  elsif p_stage = 'winner' then
    if l.current_winner_id is null then return jsonb_build_object('status', 'nothing_to_show'); end if;
    v := public.raffle_set_live(p_session, 'winner', l.current_winner_id,
           jsonb_build_object('winner', public.raffle_winner_payload(l.current_winner_id)), false);
  elsif p_stage = 'settings' then
    v := public.raffle_set_live(p_session, null, null, coalesce(p_payload, '{}'::jsonb), false);
  elsif p_stage = 'announce' then
    v := public.raffle_set_live(p_session, 'announce', null,
           jsonb_build_object('announce_gift', public.raffle_next_gift(p_session)), true);
  else
    v := public.raffle_set_live(p_session, p_stage, l.current_winner_id, coalesce(p_payload, '{}'::jsonb), true);
  end if;
  return jsonb_build_object('status', 'ok', 'state_version', v.state_version);
end;
$$;

-- refresh the winner's photo path after an admin uploaded a missing photo
create or replace function public.raffle_refresh_winner(p_session uuid)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare l public.raffle_live_state;
begin
  perform public.raffle_require('operator');
  select * into l from public.raffle_live_state where session_id = p_session;
  if l.current_winner_id is null then return jsonb_build_object('status', 'nothing_to_refresh'); end if;
  perform public.raffle_set_live(p_session, null, null, jsonb_build_object('winner', public.raffle_winner_payload(l.current_winner_id)), false);
  return jsonb_build_object('status', 'ok');
end;
$$;

create or replace function public.raffle_set_status(p_session uuid, p_action text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare s public.raffle_sessions; v_new text;
begin
  perform public.raffle_require('operator');
  select * into s from public.raffle_sessions where id = p_session for update;
  if s.id is null then return jsonb_build_object('status', 'not_found'); end if;
  if p_action = 'pause' and s.status = 'live' then v_new := 'paused';
  elsif p_action = 'resume' and s.status = 'paused' then v_new := 'live';
  elsif p_action = 'complete' and s.status in ('live','paused') then
    if exists (select 1 from public.raffle_gifts g where g.session_id = p_session and g.status <> 'completed') then
      return jsonb_build_object('status', 'gifts_remaining');
    end if;
    v_new := 'completed';
  elsif p_action = 'cancel' and s.status in ('draft','ready') then v_new := 'cancelled';
  elsif p_action = 'cancel' and s.is_rehearsal and s.status in ('live','paused') then v_new := 'cancelled';
  else
    return jsonb_build_object('status', 'invalid_transition', 'current', s.status);
  end if;
  update public.raffle_sessions set status = v_new, updated_at = now(),
         completed_at = case when v_new = 'completed' then now() else completed_at end
   where id = p_session;
  perform public.raffle_set_live(p_session,
     case v_new when 'paused' then 'paused' when 'completed' then 'final' when 'live' then
       (select case when l.current_stage = 'paused' then coalesce(l.presentation_payload->>'stage_before_pause', 'session_open') else l.current_stage end
          from public.raffle_live_state l where l.session_id = p_session)
     else 'session_open' end,
     (select l.current_winner_id from public.raffle_live_state l where l.session_id = p_session),
     case when v_new = 'paused' then jsonb_build_object('stage_before_pause',
            (select case when l.current_stage = 'draw' then 'winner' else l.current_stage end from public.raffle_live_state l where l.session_id = p_session))
          else '{}'::jsonb end,
     false);
  perform public.raffle_log(p_session, null, null, 'session_' || p_action, jsonb_build_object('status', s.status), jsonb_build_object('status', v_new), null, null, null);
  return jsonb_build_object('status', 'ok', 'session_status', v_new);
end;
$$;

create or replace function public.raffle_mark_collected(p_winner uuid, p_collected boolean)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare w public.raffle_winners;
begin
  perform public.raffle_require('gift');
  select * into w from public.raffle_winners where id = p_winner for update;
  if w.id is null then return jsonb_build_object('status', 'not_found'); end if;
  if w.winner_status <> 'confirmed' then return jsonb_build_object('status', 'winner_not_confirmed'); end if;
  update public.raffle_winners
     set gift_collection_status = case when p_collected then 'collected' else 'pending' end,
         collected_at = case when p_collected then now() end,
         collected_by = case when p_collected then auth.uid() end
   where id = p_winner;
  perform public.raffle_log(w.session_id, w.gift_id, p_winner, case when p_collected then 'gift_collected' else 'gift_collection_undone' end,
          jsonb_build_object('gift_collection_status', w.gift_collection_status), null, null, null, null);
  return jsonb_build_object('status', 'ok');
end;
$$;

create or replace function public.raffle_reset_rehearsal()
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_n int;
begin
  perform public.raffle_require('operator');
  with d as (delete from public.raffle_sessions where is_rehearsal returning 1) select count(*) into v_n from d;
  return jsonb_build_object('status', 'ok', 'deleted_sessions', v_n);
end;
$$;

-- PUBLIC: status only (no participant data)
create or replace function public.public_raffle_status()
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(
    (select jsonb_build_object(
        'status', case s.status when 'draft' then 'coming_soon' when 'live' then 'live' when 'paused' then 'paused'
                                 when 'completed' then 'completed' when 'ready' then 'ready' end,
        'total_gifts', s.total_gifts)
       from public.raffle_sessions s
      where not s.is_rehearsal and s.status <> 'cancelled'
      order by case s.status when 'live' then 0 when 'paused' then 0 when 'ready' then 1 when 'draft' then 2 else 3 end,
               s.created_at desc
      limit 1),
    jsonb_build_object('status', 'coming_soon', 'total_gifts', null));
$$;

-- public settings: + logo and photo flags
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
    'logo_url',               s.logo_url,
    'photo_upload_enabled',   s.photo_upload_enabled,
    'allow_photo_update',     s.allow_photo_update,
    'raffle',                 public.public_raffle_status(),
    'server_time',            now()
  );
end;
$$;

-- ---------------------------------------------------------------------
-- 7. Storage buckets + realtime (Supabase only; skipped on plain Postgres)
-- ---------------------------------------------------------------------
do $$
begin
  if exists (select 1 from information_schema.tables where table_schema = 'storage' and table_name = 'buckets') then
    insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    values ('employee-photos', 'employee-photos', false, 10485760, array['image/jpeg','image/png','image/webp'])
    on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;
    insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    values ('raffle-gifts', 'raffle-gifts', true, 10485760, array['image/jpeg','image/png','image/webp'])
    on conflict (id) do update set public = true, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

    execute 'drop policy if exists employee_photos_admin_read on storage.objects';
    execute 'create policy employee_photos_admin_read on storage.objects for select to authenticated using (bucket_id = ''employee-photos'' and (select public.is_admin()))';
    execute 'drop policy if exists employee_photos_writer_insert on storage.objects';
    execute 'create policy employee_photos_writer_insert on storage.objects for insert to authenticated with check (bucket_id = ''employee-photos'' and (select public.is_admin_writer()))';
    execute 'drop policy if exists employee_photos_writer_update on storage.objects';
    execute 'create policy employee_photos_writer_update on storage.objects for update to authenticated using (bucket_id = ''employee-photos'' and (select public.is_admin_writer())) with check (bucket_id = ''employee-photos'' and (select public.is_admin_writer()))';
    execute 'drop policy if exists employee_photos_writer_delete on storage.objects';
    execute 'create policy employee_photos_writer_delete on storage.objects for delete to authenticated using (bucket_id = ''employee-photos'' and (select public.is_admin_writer()))';

    execute 'drop policy if exists raffle_gifts_operator_insert on storage.objects';
    execute 'create policy raffle_gifts_operator_insert on storage.objects for insert to authenticated with check (bucket_id = ''raffle-gifts'' and ((select public.is_raffle_operator()) or (select public.is_admin_writer())))';
    execute 'drop policy if exists raffle_gifts_operator_update on storage.objects';
    execute 'create policy raffle_gifts_operator_update on storage.objects for update to authenticated using (bucket_id = ''raffle-gifts'' and ((select public.is_raffle_operator()) or (select public.is_admin_writer())))';
    execute 'drop policy if exists raffle_gifts_operator_delete on storage.objects';
    execute 'create policy raffle_gifts_operator_delete on storage.objects for delete to authenticated using (bucket_id = ''raffle-gifts'' and ((select public.is_raffle_operator()) or (select public.is_admin_writer())))';
  end if;

  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'raffle_live_state') then
      execute 'alter publication supabase_realtime add table public.raffle_live_state';
    end if;
    if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'raffle_winners') then
      execute 'alter publication supabase_realtime add table public.raffle_winners';
    end if;
  end if;
end $$;

-- ---------------------------------------------------------------------
-- 8. Privileges (deny by default; explicit grants)
-- ---------------------------------------------------------------------
revoke all on public.employee_photos, public.raffle_sessions, public.raffle_gifts, public.raffle_participants,
              public.raffle_winners, public.raffle_live_state, public.raffle_audit_logs from anon, authenticated;
grant select on public.employee_photos, public.raffle_sessions, public.raffle_gifts, public.raffle_participants,
               public.raffle_winners, public.raffle_live_state, public.raffle_audit_logs to authenticated;
grant all on public.employee_photos, public.raffle_sessions, public.raffle_gifts, public.raffle_participants,
             public.raffle_winners, public.raffle_live_state, public.raffle_audit_logs to service_role;
grant select on public.v_employee_master to authenticated;

revoke all on all functions in schema public from public, anon, authenticated;

grant execute on function public.public_campaign_settings()                                 to anon, authenticated;
grant execute on function public.public_raffle_status()                                     to anon, authenticated;
grant execute on function public.lookup_employee(text, text, text, text)                    to anon, authenticated;
grant execute on function public.submit_tshirt_size(text, text, text, text, text)           to anon, authenticated;
grant execute on function public.track_event(text)                                          to anon, authenticated;

grant execute on function public.normalize_employee_code(text) to authenticated;
grant execute on function public.clean_text(text)              to authenticated;

grant execute on function public.is_admin()                                    to authenticated;
grant execute on function public.is_admin_writer()                             to authenticated;
grant execute on function public.is_super_admin()                              to authenticated;
grant execute on function public.is_raffle_operator()                          to authenticated;
grant execute on function public.is_gift_coordinator()                         to authenticated;
grant execute on function public.admin_role()                                  to authenticated;
grant execute on function public.has_admin_role(text[])                        to authenticated;
grant execute on function public.admin_import_employees(jsonb, jsonb)          to authenticated;
grant execute on function public.admin_set_size(uuid, text, text)              to authenticated;
grant execute on function public.admin_reset_submission(uuid, text)            to authenticated;
grant execute on function public.admin_generate_pins(boolean)                  to authenticated;
grant execute on function public.admin_set_employee_pin(uuid, text)            to authenticated;
grant execute on function public.admin_set_pins_to_code(boolean)               to authenticated;
grant execute on function public.admin_verification_stats()                    to authenticated;
grant execute on function public.admin_log_export(text, integer)               to authenticated;
grant execute on function public.admin_set_employee_photo(uuid, text, text, boolean) to authenticated;
grant execute on function public.admin_remove_employee_photo(uuid)             to authenticated;

grant execute on function public.raffle_preview_participants(jsonb)            to authenticated;
grant execute on function public.raffle_create_session(text, integer, boolean, jsonb) to authenticated;
grant execute on function public.raffle_update_session(uuid, jsonb)            to authenticated;
grant execute on function public.raffle_update_gift(uuid, jsonb)               to authenticated;
grant execute on function public.raffle_set_ready(uuid)                        to authenticated;
grant execute on function public.raffle_start_session(uuid)                    to authenticated;
grant execute on function public.raffle_draw(uuid, integer, text)              to authenticated;
grant execute on function public.raffle_confirm_winner(uuid)                   to authenticated;
grant execute on function public.raffle_redraw(uuid, text, text)               to authenticated;
grant execute on function public.raffle_set_stage(uuid, text, jsonb)           to authenticated;
grant execute on function public.raffle_refresh_winner(uuid)                   to authenticated;
grant execute on function public.raffle_set_status(uuid, text)                 to authenticated;
grant execute on function public.raffle_mark_collected(uuid, boolean)          to authenticated;
grant execute on function public.raffle_reset_rehearsal()                      to authenticated;

grant execute on all functions in schema public to service_role;
