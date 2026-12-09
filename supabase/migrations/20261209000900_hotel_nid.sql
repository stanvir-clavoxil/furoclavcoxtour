-- =====================================================================
-- Furoclav Celebration 2026 — 09: Hotel Room Booking – Mandatory NID Submission
-- ADDITIVE ONLY. Creates NEW tables / functions / buckets. No existing table,
-- row, policy or function is modified (employees, T-shirt submissions,
-- photos, raffle, settings and accounts are untouched).
--
-- Security model
--   * NID files live in the PRIVATE bucket hotel-nid-documents. There are NO
--     storage policies for anon/authenticated on that bucket: every read and
--     write goes through the hotel-nid Edge Function (service role), which
--     re-checks the caller (employee upload session or admin permission) and
--     writes an access-log row before issuing a short-lived signed URL.
--   * Employees never get a URL to an uploaded NID (PIN = own code), they only
--     see statuses.
--   * Admin access: super_admin always; any other admin only with an explicit
--     row in hotel_nid_permissions (view / manage / bulk export).
--     Raffle operators, gift coordinators and viewers have NO access by default.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. Tables
-- ---------------------------------------------------------------------
create table if not exists public.hotel_nid_settings (
  singleton            boolean primary key default true,
  module_enabled       boolean not null default true,
  submission_open_at   timestamptz,
  submission_deadline  timestamptz,
  max_file_size_mb     integer not null default 10,
  allow_replacement    boolean not null default true,
  admin_verification   boolean not null default false,
  pdf_orientation      text    not null default 'landscape',
  pdf_index_page       boolean not null default true,
  export_sort          text    not null default 'region,designation,code',
  jpg_quality          integer not null default 92,
  export_expiry_hours  integer not null default 24,
  retention_days       integer not null default 30,
  updated_at           timestamptz not null default now(),
  updated_by           uuid,
  constraint hotel_nid_settings_singleton check (singleton),
  constraint hotel_nid_settings_size   check (max_file_size_mb between 1 and 20),
  constraint hotel_nid_settings_orient check (pdf_orientation in ('landscape','portrait')),
  constraint hotel_nid_settings_sort   check (export_sort in ('region,designation,code','designation,region,code','code','name','region,name')),
  constraint hotel_nid_settings_jpg    check (jpg_quality between 60 and 100),
  constraint hotel_nid_settings_expiry check (export_expiry_hours between 1 and 168),
  constraint hotel_nid_settings_keep   check (retention_days between 1 and 365),
  constraint hotel_nid_settings_window check (submission_open_at is null or submission_deadline is null or submission_open_at < submission_deadline)
);
insert into public.hotel_nid_settings (singleton) values (true) on conflict (singleton) do nothing;

create table if not exists public.hotel_nid_permissions (
  user_id          uuid primary key references public.admin_profiles(user_id) on delete cascade,
  can_view         boolean not null default true,
  can_manage       boolean not null default false,
  can_bulk_export  boolean not null default false,
  granted_by       uuid,
  granted_at       timestamptz not null default now()
);

create table if not exists public.hotel_nid_submissions (
  id                      uuid primary key default gen_random_uuid(),
  employee_id             uuid not null references public.employees(id) on delete cascade,
  submission_status       text not null default 'not_submitted',
  verification_status     text not null default 'not_reviewed',
  hotel_booking_readiness text not null default 'not_ready',
  submitted_at            timestamptz,
  verified_at             timestamptz,
  verified_by             uuid,
  resubmission_reason     text,
  internal_remarks        text,
  created_at              timestamptz not null default now(),
  updated_at              timestamptz not null default now(),
  constraint hotel_nid_submissions_employee_key unique (employee_id),
  constraint hotel_nid_submissions_status_check check (submission_status in
    ('not_submitted','front_uploaded','back_uploaded','draft_incomplete','both_sides_submitted','under_review','verified','resubmission_required')),
  constraint hotel_nid_submissions_verif_check check (verification_status in ('not_reviewed','pending','verified','resubmission_required')),
  constraint hotel_nid_submissions_ready_check check (hotel_booking_readiness in ('ready','not_ready')),
  constraint hotel_nid_submissions_reason_len check (resubmission_reason is null or char_length(resubmission_reason) <= 500),
  constraint hotel_nid_submissions_remarks_len check (internal_remarks is null or char_length(internal_remarks) <= 1000)
);
create index if not exists hotel_nid_submissions_status_idx on public.hotel_nid_submissions (submission_status);
create index if not exists hotel_nid_submissions_ready_idx  on public.hotel_nid_submissions (hotel_booking_readiness);

create table if not exists public.hotel_nid_documents (
  id                     uuid primary key default gen_random_uuid(),
  submission_id          uuid not null references public.hotel_nid_submissions(id) on delete cascade,
  document_side          text not null,
  original_storage_path  text not null,
  normalized_image_path  text,
  original_filename      text,
  mime_type              text not null,
  file_size              bigint not null,
  document_status        text not null default 'active',
  upload_source          text not null default 'employee',
  uploaded_at            timestamptz not null default now(),
  uploaded_by            uuid,
  updated_at             timestamptz not null default now(),
  constraint hotel_nid_documents_side_check   check (document_side in ('front','back','combined_source_pdf')),
  constraint hotel_nid_documents_status_check check (document_status in ('active','replaced','removed')),
  constraint hotel_nid_documents_source_check check (upload_source in ('employee','admin')),
  constraint hotel_nid_documents_mime_check   check (mime_type in ('image/jpeg','image/png','application/pdf')),
  constraint hotel_nid_documents_size_check   check (file_size > 0 and file_size <= 20971520),
  constraint hotel_nid_documents_path_check   check (original_storage_path ~ '^emp/[0-9a-f-]{36}/[A-Za-z0-9._-]{1,100}$'),
  constraint hotel_nid_documents_norm_check   check (normalized_image_path is null or normalized_image_path ~ '^emp/[0-9a-f-]{36}/[A-Za-z0-9._-]{1,100}$'),
  constraint hotel_nid_documents_norm_req     check (document_side = 'combined_source_pdf' or normalized_image_path is not null)
);
-- one active front, one active back (and one active combined source) per employee
create unique index if not exists hotel_nid_documents_one_active on public.hotel_nid_documents (submission_id, document_side) where document_status = 'active';
create index if not exists hotel_nid_documents_submission_idx on public.hotel_nid_documents (submission_id);

create table if not exists public.hotel_nid_export_jobs (
  id                      uuid primary key default gen_random_uuid(),
  requested_by            uuid not null,
  export_format           text not null,
  selected_employee_ids   uuid[] not null default '{}',
  filter_configuration    jsonb not null default '{}'::jsonb,
  total_employees         integer not null default 0,
  processed_employees     integer not null default 0,
  export_status           text not null default 'running',
  output_filename         text,
  temporary_storage_path  text,
  error_summary           jsonb,
  created_at              timestamptz not null default now(),
  completed_at            timestamptz,
  expires_at              timestamptz,
  constraint hotel_nid_export_jobs_format_check check (export_format in
    ('combined_pdf','individual_pdf_zip','separate_jpg_zip','combined_jpg_zip','pending_list_xlsx','report_xlsx','single_pdf','single_jpg')),
  constraint hotel_nid_export_jobs_status_check check (export_status in
    ('running','completed','completed_with_errors','failed','cancelled','expired')),
  constraint hotel_nid_export_jobs_path_check check (temporary_storage_path is null or temporary_storage_path ~ '^jobs/[0-9a-f-]{36}/[A-Za-z0-9._-]{1,160}$')
);
create index if not exists hotel_nid_export_jobs_created_idx on public.hotel_nid_export_jobs (created_at desc);
create index if not exists hotel_nid_export_jobs_requested_idx on public.hotel_nid_export_jobs (requested_by);

create table if not exists public.hotel_nid_access_logs (
  id          uuid primary key default gen_random_uuid(),
  actor_id    uuid,
  actor_type  text not null,
  employee_id uuid,
  action      text not null,
  details     jsonb,
  created_at  timestamptz not null default now(),
  constraint hotel_nid_access_logs_actor_check check (actor_type in ('employee','admin','system'))
);
create index if not exists hotel_nid_access_logs_created_idx on public.hotel_nid_access_logs (created_at desc);
create index if not exists hotel_nid_access_logs_employee_idx on public.hotel_nid_access_logs (employee_id);

-- short-lived employee upload sessions (token hash only; token lives in page memory)
create table if not exists public.hotel_nid_upload_sessions (
  token_hash  text primary key,
  employee_id uuid not null references public.employees(id) on delete cascade,
  created_at  timestamptz not null default now(),
  expires_at  timestamptz not null,
  constraint hotel_nid_upload_sessions_hash check (token_hash ~ '^[0-9a-f]{64}$')
);
create index if not exists hotel_nid_upload_sessions_exp_idx on public.hotel_nid_upload_sessions (expires_at);

alter table public.hotel_nid_settings        enable row level security;
alter table public.hotel_nid_permissions     enable row level security;
alter table public.hotel_nid_submissions     enable row level security;
alter table public.hotel_nid_documents       enable row level security;
alter table public.hotel_nid_export_jobs     enable row level security;
alter table public.hotel_nid_access_logs     enable row level security;
alter table public.hotel_nid_upload_sessions enable row level security;
-- deny by default: no table policies; all access is through the functions below.
revoke all on public.hotel_nid_settings, public.hotel_nid_permissions, public.hotel_nid_submissions, public.hotel_nid_documents,
              public.hotel_nid_export_jobs, public.hotel_nid_access_logs, public.hotel_nid_upload_sessions from public, anon, authenticated;
grant all on public.hotel_nid_settings, public.hotel_nid_permissions, public.hotel_nid_submissions, public.hotel_nid_documents,
             public.hotel_nid_export_jobs, public.hotel_nid_access_logs, public.hotel_nid_upload_sessions to service_role;

-- ---------------------------------------------------------------------
-- 2. Permission helpers
-- ---------------------------------------------------------------------
create or replace function public.hotel_nid_user_access(p_user uuid, p_level text)
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce((
    select case
      when a.role = 'super_admin' then true
      when p_level = 'view'   then coalesce(p.can_view or p.can_manage or p.can_bulk_export, false)
      when p_level = 'manage' then coalesce(p.can_manage, false)
      when p_level = 'export' then coalesce(p.can_bulk_export, false)
      when p_level = 'super'  then false
      else false end
    from public.admin_profiles a
    left join public.hotel_nid_permissions p on p.user_id = a.user_id
    where a.user_id = p_user and a.is_active), false);
$$;

create or replace function public.hotel_nid_access(p_level text)
returns boolean language sql stable security definer set search_path = '' as $$
  select public.hotel_nid_user_access(auth.uid(), p_level);
$$;

create or replace function public.hotel_nid_require(p_level text)
returns void language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.hotel_nid_access(p_level) then
    raise exception 'not_authorized' using errcode = '42501';
  end if;
end;
$$;

create or replace function public.hotel_nid_my_access()
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'view',   public.hotel_nid_access('view'),
    'manage', public.hotel_nid_access('manage'),
    'export', public.hotel_nid_access('export'),
    'super',  coalesce((select a.role = 'super_admin' from public.admin_profiles a where a.user_id = auth.uid() and a.is_active), false));
$$;

create or replace function public.hotel_nid_log(p_actor uuid, p_actor_type text, p_employee uuid, p_action text, p_details jsonb)
returns void language sql volatile security definer set search_path = '' as $$
  insert into public.hotel_nid_access_logs (actor_id, actor_type, employee_id, action, details)
  values (p_actor, p_actor_type, p_employee, left(p_action, 60), p_details);
$$;

-- client-side events (generated exports, reports, previews) by an authorized admin
create or replace function public.hotel_nid_log_admin(p_employee uuid, p_action text, p_details jsonb)
returns void language plpgsql volatile security definer set search_path = '' as $$
begin
  perform public.hotel_nid_require('view');
  if p_action !~ '^[a-z_]{3,60}$' then raise exception 'invalid_action' using errcode = '22023'; end if;
  perform public.hotel_nid_log(auth.uid(), 'admin', p_employee, p_action, p_details);
end;
$$;

-- ---------------------------------------------------------------------
-- 3. Status helpers
-- ---------------------------------------------------------------------
create or replace function public.hotel_nid_status_label(p text)
returns text language sql immutable set search_path = '' as $$
  select case p
    when 'not_submitted'         then 'Not Submitted'
    when 'front_uploaded'        then 'Front Side Uploaded'
    when 'back_uploaded'         then 'Back Side Uploaded'
    when 'draft_incomplete'      then 'Draft – Incomplete'
    when 'both_sides_submitted'  then 'Both Sides Submitted'
    when 'under_review'          then 'Under Review'
    when 'verified'              then 'Verified'
    when 'resubmission_required' then 'Resubmission Required'
    else coalesce(p, 'Not Submitted') end;
$$;

create or replace function public.hotel_nid_is_complete(p text)
returns boolean language sql immutable set search_path = '' as $$
  select coalesce(p in ('both_sides_submitted','under_review','verified'), false);
$$;

create or replace function public.hotel_nid_ensure_submission(p_employee uuid)
returns uuid language plpgsql volatile security definer set search_path = '' as $$
declare v_id uuid;
begin
  insert into public.hotel_nid_submissions (employee_id) values (p_employee)
  on conflict (employee_id) do nothing;
  select id into v_id from public.hotel_nid_submissions where employee_id = p_employee;
  return v_id;
end;
$$;

-- draft status from the active documents (used after uploads / removals)
create or replace function public.hotel_nid_draft_status(p_submission uuid)
returns text language sql stable security definer set search_path = '' as $$
  select case
    when bool_or(document_side = 'front') and bool_or(document_side = 'back') then 'draft_incomplete'
    when bool_or(document_side = 'front') then 'front_uploaded'
    when bool_or(document_side = 'back')  then 'back_uploaded'
    else 'not_submitted' end
  from (select document_side from public.hotel_nid_documents
         where submission_id = p_submission and document_status = 'active'
        union all select null) d;
$$;

-- mark a submission complete (employee "Submit NID" or admin upload on behalf)
create or replace function public.hotel_nid_complete_internal(p_submission uuid)
returns text language plpgsql volatile security definer set search_path = '' as $$
declare
  v_verif boolean;
  v_new text;
begin
  select admin_verification into v_verif from public.hotel_nid_settings limit 1;
  if (select count(distinct document_side) from public.hotel_nid_documents
       where submission_id = p_submission and document_status = 'active' and document_side in ('front','back')) < 2 then
    return 'both_sides_required';
  end if;
  v_new := case when coalesce(v_verif, false) then 'under_review' else 'both_sides_submitted' end;
  update public.hotel_nid_submissions set
    submission_status = v_new,
    verification_status = case when coalesce(v_verif, false) then 'pending' else 'not_reviewed' end,
    hotel_booking_readiness = case when coalesce(v_verif, false) then 'not_ready' else 'ready' end,
    submitted_at = now(), verified_at = null, verified_by = null, resubmission_reason = null, updated_at = now()
  where id = p_submission;
  return 'ok';
end;
$$;

-- public state of one employee's NID submission: statuses only, never paths/URLs
create or replace function public.hotel_nid_state(p_employee uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  with s as (select * from public.hotel_nid_submissions where employee_id = p_employee),
       d as (select x.* from public.hotel_nid_documents x join s on s.id = x.submission_id where x.document_status = 'active'),
       st as (select * from public.hotel_nid_settings limit 1)
  select jsonb_build_object(
    'submission_status', coalesce((select submission_status from s), 'not_submitted'),
    'submission_label',  public.hotel_nid_status_label(coalesce((select submission_status from s), 'not_submitted')),
    'verification_status', coalesce((select verification_status from s), 'not_reviewed'),
    'readiness',         coalesce((select hotel_booking_readiness from s), 'not_ready'),
    'submitted_at',      (select submitted_at from s),
    'resubmission_reason', (select resubmission_reason from s),
    'front', (select jsonb_build_object('uploaded_at', uploaded_at, 'mime_type', mime_type, 'file_size', file_size) from d where document_side = 'front'),
    'back',  (select jsonb_build_object('uploaded_at', uploaded_at, 'mime_type', mime_type, 'file_size', file_size) from d where document_side = 'back'),
    'combined_source', exists (select 1 from d where document_side = 'combined_source_pdf'),
    'settings', (select jsonb_build_object(
        'module_enabled', module_enabled, 'open_at', submission_open_at, 'deadline', submission_deadline,
        'max_file_size_mb', max_file_size_mb, 'allow_replacement', allow_replacement,
        'admin_verification', admin_verification) from st),
    'window_open', (select module_enabled and (submission_open_at is null or submission_open_at <= now())
                                          and (submission_deadline is null or now() <= submission_deadline) from st),
    'can_upload', (select st.module_enabled
                      and (st.submission_open_at is null or st.submission_open_at <= now())
                      and (st.submission_deadline is null or now() <= st.submission_deadline)
                      and (case coalesce((select submission_status from s), 'not_submitted')
                             when 'verified' then false
                             when 'both_sides_submitted' then st.allow_replacement
                             when 'under_review' then st.allow_replacement
                             else true end)
                   from st));
$$;

-- ---------------------------------------------------------------------
-- 4. Employee self-service (service role = hotel-nid Edge Function only)
-- ---------------------------------------------------------------------
create or replace function public.hotel_nid_employee_begin(p_role text, p_code text, p_pin text, p_ip text, p_token_hash text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare
  r record;
  e public.employees;
  v_photo text;
begin
  if not public.hit_rate_limit('nid:' || coalesce(p_ip, 'unknown'), 30, 600) then
    return jsonb_build_object('status', 'rate_limited');
  end if;
  select * into r from public.resolve_employee(p_role, p_code, p_pin, coalesce(p_ip, 'unknown'), 'pin');
  if r.status <> 'ok' then return jsonb_build_object('status', r.status); end if;
  select * into e from public.employees where id = r.employee_id;
  delete from public.hotel_nid_upload_sessions where expires_at < now() - interval '1 day';
  insert into public.hotel_nid_upload_sessions (token_hash, employee_id, expires_at)
  values (p_token_hash, e.id, now() + interval '45 minutes');
  select storage_path into v_photo from public.employee_photos where employee_id = e.id and photo_status = 'active' limit 1;
  perform public.hotel_nid_log(null, 'employee', e.id, 'employee_verified', null);
  return jsonb_build_object('status', 'ok', 'employee_id', e.id,
    'employee', jsonb_build_object('employee_code', e.employee_code, 'full_name', e.full_name,
                                   'designation', e.designation, 'region_name', e.region_name),
    'photo_path', v_photo,
    'nid', public.hotel_nid_state(e.id));
end;
$$;

create or replace function public.hotel_nid_session_employee(p_token_hash text)
returns uuid language sql stable security definer set search_path = '' as $$
  select employee_id from public.hotel_nid_upload_sessions where token_hash = p_token_hash and expires_at > now();
$$;

-- p_docs: [{side, original_path, normalized_path, filename, mime_type, file_size}, ...]
-- returns { status, replaced_paths[] (files no longer referenced by any active document) }
create or replace function public.hotel_nid_register_upload(p_employee uuid, p_actor uuid, p_source text, p_docs jsonb)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare
  v_sub uuid;
  v_state jsonb := public.hotel_nid_state(p_employee);
  v_status text;
  d jsonb;
  v_old text[] := '{}';
  v_sides text[];
  v_paths text[];
begin
  if p_source not in ('employee','admin') then raise exception 'invalid_source' using errcode = '22023'; end if;
  if p_source = 'employee' and not coalesce((v_state->>'can_upload')::boolean, false) then
    return jsonb_build_object('status', case when not coalesce((v_state->>'window_open')::boolean, false) then 'nid_closed' else 'nid_locked' end);
  end if;
  if jsonb_typeof(p_docs) <> 'array' or jsonb_array_length(p_docs) = 0 or jsonb_array_length(p_docs) > 3 then
    raise exception 'invalid_docs' using errcode = '22023';
  end if;
  select array_agg(x->>'side') into v_sides from jsonb_array_elements(p_docs) x;
  if exists (select 1 from unnest(v_sides) s where s not in ('front','back','combined_source_pdf'))
     or (select count(*) from unnest(v_sides)) <> (select count(distinct s) from unnest(v_sides) s) then
    raise exception 'invalid_docs' using errcode = '22023';
  end if;

  v_sub := public.hotel_nid_ensure_submission(p_employee);
  perform 1 from public.hotel_nid_submissions where id = v_sub for update;
  select submission_status into v_status from public.hotel_nid_submissions where id = v_sub;

  -- paths of documents that will be replaced
  select coalesce(array_agg(p), '{}') into v_old from (
    select original_storage_path p from public.hotel_nid_documents
     where submission_id = v_sub and document_status = 'active' and document_side = any(v_sides)
    union select normalized_image_path from public.hotel_nid_documents
     where submission_id = v_sub and document_status = 'active' and document_side = any(v_sides) and normalized_image_path is not null) z;

  update public.hotel_nid_documents set document_status = 'replaced', updated_at = now()
   where submission_id = v_sub and document_status = 'active' and document_side = any(v_sides);

  for d in select * from jsonb_array_elements(p_docs) loop
    if (d->>'original_path') not like 'emp/' || p_employee::text || '/%'
       or (d->>'normalized_path' is not null and (d->>'normalized_path') not like 'emp/' || p_employee::text || '/%') then
      raise exception 'invalid_path' using errcode = '22023';
    end if;
    insert into public.hotel_nid_documents (submission_id, document_side, original_storage_path, normalized_image_path,
      original_filename, mime_type, file_size, upload_source, uploaded_by)
    values (v_sub, d->>'side', d->>'original_path', d->>'normalized_path', left(d->>'filename', 200),
            d->>'mime_type', (d->>'file_size')::bigint, p_source, p_actor);
  end loop;

  -- a combined source PDF that no active front/back refers to any more is retired
  update public.hotel_nid_documents c set document_status = 'replaced', updated_at = now()
   where c.submission_id = v_sub and c.document_status = 'active' and c.document_side = 'combined_source_pdf'
     and not exists (select 1 from public.hotel_nid_documents f where f.submission_id = v_sub and f.document_status = 'active'
                       and f.document_side in ('front','back') and f.original_storage_path = c.original_storage_path);

  -- files still referenced by an active document must be kept
  select coalesce(array_agg(p), '{}') into v_paths from unnest(v_old) p
   where not exists (select 1 from public.hotel_nid_documents a where a.submission_id = v_sub and a.document_status = 'active'
                       and (a.original_storage_path = p or a.normalized_image_path = p));

  if p_source = 'admin' then
    -- admin upload on behalf / replacement: completes the submission when both sides exist
    if public.hotel_nid_complete_internal(v_sub) <> 'ok' then
      update public.hotel_nid_submissions set submission_status = public.hotel_nid_draft_status(v_sub),
        verification_status = 'not_reviewed', hotel_booking_readiness = 'not_ready', updated_at = now() where id = v_sub;
    end if;
  else
    update public.hotel_nid_submissions set
      submission_status = case when v_status = 'resubmission_required' then 'resubmission_required'
                               else public.hotel_nid_draft_status(v_sub) end,
      verification_status = case when v_status = 'resubmission_required' then 'resubmission_required' else 'not_reviewed' end,
      hotel_booking_readiness = 'not_ready', verified_at = null, verified_by = null, updated_at = now()
    where id = v_sub;
  end if;

  perform public.hotel_nid_log(p_actor, p_source, p_employee,
    case when exists (select 1 from public.hotel_nid_documents where submission_id = v_sub and document_status = 'replaced' and document_side = any(v_sides))
         then 'nid_replaced' else 'nid_uploaded' end,
    jsonb_build_object('sides', to_jsonb(v_sides)));
  return jsonb_build_object('status', 'ok', 'replaced_paths', to_jsonb(v_paths), 'nid', public.hotel_nid_state(p_employee));
end;
$$;

create or replace function public.hotel_nid_employee_remove(p_employee uuid, p_side text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare
  v_sub uuid;
  v_state jsonb := public.hotel_nid_state(p_employee);
  v_status text;
  v_old text[];
begin
  if p_side not in ('front','back') then raise exception 'invalid_side' using errcode = '22023'; end if;
  select id, submission_status into v_sub, v_status from public.hotel_nid_submissions where employee_id = p_employee for update;
  if v_sub is null then return jsonb_build_object('status', 'ok', 'removed_paths', '[]'::jsonb, 'nid', v_state); end if;
  if public.hotel_nid_is_complete(v_status) or not coalesce((v_state->>'can_upload')::boolean, false) then
    return jsonb_build_object('status', 'nid_locked');
  end if;
  select array[original_storage_path, normalized_image_path] into v_old from public.hotel_nid_documents
   where submission_id = v_sub and document_status = 'active' and document_side = p_side;
  update public.hotel_nid_documents set document_status = 'removed', updated_at = now()
   where submission_id = v_sub and document_status = 'active' and document_side = p_side;
  update public.hotel_nid_documents c set document_status = 'replaced', updated_at = now()
   where c.submission_id = v_sub and c.document_status = 'active' and c.document_side = 'combined_source_pdf'
     and not exists (select 1 from public.hotel_nid_documents f where f.submission_id = v_sub and f.document_status = 'active'
                       and f.document_side in ('front','back') and f.original_storage_path = c.original_storage_path);
  update public.hotel_nid_submissions set
    submission_status = case when v_status = 'resubmission_required' then v_status else public.hotel_nid_draft_status(v_sub) end,
    updated_at = now() where id = v_sub;
  perform public.hotel_nid_log(null, 'employee', p_employee, 'nid_side_removed', jsonb_build_object('side', p_side));
  return jsonb_build_object('status', 'ok',
    'removed_paths', coalesce((select to_jsonb(array_agg(p)) from unnest(coalesce(v_old, '{}')) p
       where p is not null and not exists (select 1 from public.hotel_nid_documents a where a.submission_id = v_sub
         and a.document_status = 'active' and (a.original_storage_path = p or a.normalized_image_path = p))), '[]'::jsonb),
    'nid', public.hotel_nid_state(p_employee));
end;
$$;

create or replace function public.hotel_nid_employee_submit(p_employee uuid)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare
  v_sub uuid;
  v_state jsonb := public.hotel_nid_state(p_employee);
  v_res text;
  e public.employees;
begin
  select * into e from public.employees where id = p_employee;
  if not coalesce((v_state->>'window_open')::boolean, false) then return jsonb_build_object('status', 'nid_closed'); end if;
  select id into v_sub from public.hotel_nid_submissions where employee_id = p_employee for update;
  if v_sub is null then return jsonb_build_object('status', 'both_sides_required'); end if;
  if (v_state->>'submission_status') = 'verified' then return jsonb_build_object('status', 'nid_locked'); end if;
  v_res := public.hotel_nid_complete_internal(v_sub);
  if v_res <> 'ok' then return jsonb_build_object('status', v_res); end if;
  perform public.hotel_nid_log(null, 'employee', p_employee, 'nid_submitted', null);
  return jsonb_build_object('status', 'ok', 'full_name', e.full_name, 'nid', public.hotel_nid_state(p_employee));
end;
$$;

-- active document paths for signing (service role only)
create or replace function public.hotel_nid_doc_paths(p_employee_ids uuid[])
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_object_agg(s.employee_id, docs), '{}'::jsonb) from (
    select s.employee_id, jsonb_object_agg(d.document_side, jsonb_build_object(
      'original_path', d.original_storage_path, 'normalized_path', d.normalized_image_path,
      'filename', d.original_filename, 'mime_type', d.mime_type, 'file_size', d.file_size,
      'uploaded_at', d.uploaded_at)) docs
    from public.hotel_nid_submissions s
    join public.hotel_nid_documents d on d.submission_id = s.id and d.document_status = 'active'
    where s.employee_id = any(p_employee_ids)
    group by s.employee_id) s;
$$;

-- retention / deletion: removes ONLY NID data (new tables) and returns the storage paths to delete
create or replace function public.hotel_nid_purge(p_employee uuid)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare
  v_paths text[];
  v_n integer;
begin
  select coalesce(array_agg(distinct p), '{}') into v_paths from (
    select d.original_storage_path p from public.hotel_nid_documents d join public.hotel_nid_submissions s on s.id = d.submission_id
     where p_employee is null or s.employee_id = p_employee
    union select d.normalized_image_path from public.hotel_nid_documents d join public.hotel_nid_submissions s on s.id = d.submission_id
     where (p_employee is null or s.employee_id = p_employee) and d.normalized_image_path is not null) z;
  delete from public.hotel_nid_submissions where p_employee is null or employee_id = p_employee;
  get diagnostics v_n = row_count;
  delete from public.hotel_nid_upload_sessions where p_employee is null or employee_id = p_employee;
  return jsonb_build_object('status', 'ok', 'paths', to_jsonb(v_paths), 'submissions_deleted', v_n);
end;
$$;

-- ---------------------------------------------------------------------
-- 5. Admin functions (authenticated; checked with hotel_nid_require)
-- ---------------------------------------------------------------------
create or replace function public.hotel_nid_admin_list()
returns table (
  employee_id uuid, employee_code text, full_name text, designation text, region_name text, is_active boolean,
  submission_status text, verification_status text, hotel_booking_readiness text,
  submitted_at timestamptz, verified_at timestamptz, resubmission_reason text, internal_remarks text, updated_at timestamptz,
  front_uploaded_at timestamptz, front_mime text, front_size bigint, front_source text,
  back_uploaded_at timestamptz, back_mime text, back_size bigint, back_source text,
  has_combined_source boolean, has_photo boolean)
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.hotel_nid_require('view');
  return query
  select e.id, e.employee_code, e.full_name, e.designation, e.region_name, e.is_active,
         coalesce(s.submission_status, 'not_submitted'), coalesce(s.verification_status, 'not_reviewed'),
         coalesce(s.hotel_booking_readiness, 'not_ready'),
         s.submitted_at, s.verified_at, s.resubmission_reason, s.internal_remarks, s.updated_at,
         f.uploaded_at, f.mime_type, f.file_size, f.upload_source,
         b.uploaded_at, b.mime_type, b.file_size, b.upload_source,
         exists (select 1 from public.hotel_nid_documents c where c.submission_id = s.id and c.document_status = 'active' and c.document_side = 'combined_source_pdf'),
         exists (select 1 from public.employee_photos p where p.employee_id = e.id and p.photo_status = 'active')
    from public.employees e
    left join public.hotel_nid_submissions s on s.employee_id = e.id
    left join public.hotel_nid_documents f on f.submission_id = s.id and f.document_status = 'active' and f.document_side = 'front'
    left join public.hotel_nid_documents b on b.submission_id = s.id and b.document_status = 'active' and b.document_side = 'back'
   order by e.region_name, e.designation, e.employee_code;
end;
$$;

create or replace function public.hotel_nid_admin_verify(p_employee uuid, p_remarks text default null)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_sub uuid; v_status text;
begin
  perform public.hotel_nid_require('manage');
  select id, submission_status into v_sub, v_status from public.hotel_nid_submissions where employee_id = p_employee for update;
  if v_sub is null or not public.hotel_nid_is_complete(v_status) then return jsonb_build_object('status', 'not_complete'); end if;
  update public.hotel_nid_submissions set submission_status = 'verified', verification_status = 'verified',
    hotel_booking_readiness = 'ready', verified_at = now(), verified_by = auth.uid(), resubmission_reason = null,
    internal_remarks = coalesce(nullif(btrim(p_remarks), ''), internal_remarks), updated_at = now()
   where id = v_sub;
  perform public.hotel_nid_log(auth.uid(), 'admin', p_employee, 'nid_verified', null);
  return jsonb_build_object('status', 'ok');
end;
$$;

create or replace function public.hotel_nid_admin_request_resubmission(p_employee uuid, p_reason text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_sub uuid;
begin
  perform public.hotel_nid_require('manage');
  if nullif(btrim(coalesce(p_reason, '')), '') is null then return jsonb_build_object('status', 'reason_required'); end if;
  v_sub := public.hotel_nid_ensure_submission(p_employee);
  update public.hotel_nid_submissions set submission_status = 'resubmission_required', verification_status = 'resubmission_required',
    hotel_booking_readiness = 'not_ready', resubmission_reason = left(btrim(p_reason), 500), verified_at = null, verified_by = null,
    updated_at = now()
   where id = v_sub;
  perform public.hotel_nid_log(auth.uid(), 'admin', p_employee, 'nid_resubmission_requested', jsonb_build_object('reason', left(btrim(p_reason), 500)));
  return jsonb_build_object('status', 'ok');
end;
$$;

create or replace function public.hotel_nid_admin_set_remarks(p_employee uuid, p_remarks text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_sub uuid;
begin
  perform public.hotel_nid_require('manage');
  v_sub := public.hotel_nid_ensure_submission(p_employee);
  update public.hotel_nid_submissions set internal_remarks = left(nullif(btrim(coalesce(p_remarks, '')), ''), 1000), updated_at = now() where id = v_sub;
  perform public.hotel_nid_log(auth.uid(), 'admin', p_employee, 'nid_remarks_updated', null);
  return jsonb_build_object('status', 'ok');
end;
$$;

create or replace function public.hotel_nid_get_settings()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare r jsonb;
begin
  perform public.hotel_nid_require('view');
  select to_jsonb(s) - 'singleton' into r from public.hotel_nid_settings s limit 1;
  return r;
end;
$$;

create or replace function public.hotel_nid_update_settings(p jsonb)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare
  o public.hotel_nid_settings;
  n public.hotel_nid_settings;
begin
  perform public.hotel_nid_require('manage');
  select * into o from public.hotel_nid_settings limit 1 for update;
  update public.hotel_nid_settings set
    module_enabled      = coalesce((p->>'module_enabled')::boolean, module_enabled),
    submission_open_at  = case when p ? 'submission_open_at'  then nullif(p->>'submission_open_at', '')::timestamptz  else submission_open_at end,
    submission_deadline = case when p ? 'submission_deadline' then nullif(p->>'submission_deadline', '')::timestamptz else submission_deadline end,
    max_file_size_mb    = coalesce((p->>'max_file_size_mb')::integer, max_file_size_mb),
    allow_replacement   = coalesce((p->>'allow_replacement')::boolean, allow_replacement),
    admin_verification  = coalesce((p->>'admin_verification')::boolean, admin_verification),
    pdf_orientation     = coalesce(p->>'pdf_orientation', pdf_orientation),
    pdf_index_page      = coalesce((p->>'pdf_index_page')::boolean, pdf_index_page),
    export_sort         = coalesce(p->>'export_sort', export_sort),
    jpg_quality         = coalesce((p->>'jpg_quality')::integer, jpg_quality),
    export_expiry_hours = coalesce((p->>'export_expiry_hours')::integer, export_expiry_hours),
    retention_days      = coalesce((p->>'retention_days')::integer, retention_days),
    updated_at = now(), updated_by = auth.uid()
  returning * into n;
  -- switching administrator verification re-evaluates readiness (NID tables only)
  if n.admin_verification and not o.admin_verification then
    update public.hotel_nid_submissions set submission_status = 'under_review', verification_status = 'pending',
      hotel_booking_readiness = 'not_ready', updated_at = now() where submission_status = 'both_sides_submitted';
  elsif not n.admin_verification and o.admin_verification then
    update public.hotel_nid_submissions set submission_status = 'both_sides_submitted', verification_status = 'not_reviewed',
      hotel_booking_readiness = 'ready', updated_at = now() where submission_status = 'under_review';
  end if;
  perform public.hotel_nid_log(auth.uid(), 'admin', null, 'nid_settings_updated',
    jsonb_build_object('old', to_jsonb(o) - 'singleton' - 'updated_at' - 'updated_by', 'new', to_jsonb(n) - 'singleton' - 'updated_at' - 'updated_by'));
  return to_jsonb(n) - 'singleton';
end;
$$;

create or replace function public.hotel_nid_list_permissions()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.hotel_nid_user_access(auth.uid(), 'super') then raise exception 'not_authorized' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('user_id', a.user_id, 'email', a.email, 'full_name', a.full_name, 'role', a.role,
           'is_active', a.is_active, 'can_view', a.role = 'super_admin' or coalesce(p.can_view or p.can_manage or p.can_bulk_export, false),
           'can_manage', a.role = 'super_admin' or coalesce(p.can_manage, false),
           'can_bulk_export', a.role = 'super_admin' or coalesce(p.can_bulk_export, false),
           'granted_at', p.granted_at) order by a.role, a.full_name)
     from public.admin_profiles a left join public.hotel_nid_permissions p on p.user_id = a.user_id), '[]'::jsonb);
end;
$$;

create or replace function public.hotel_nid_set_permission(p_user uuid, p_view boolean, p_manage boolean, p_export boolean)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v_role text;
begin
  if not public.is_super_admin() then raise exception 'not_authorized' using errcode = '42501'; end if;
  select role into v_role from public.admin_profiles where user_id = p_user;
  if v_role is null then return jsonb_build_object('status', 'not_found'); end if;
  if v_role = 'super_admin' then return jsonb_build_object('status', 'super_admin_always'); end if;
  if not (coalesce(p_view, false) or coalesce(p_manage, false) or coalesce(p_export, false)) then
    delete from public.hotel_nid_permissions where user_id = p_user;
  else
    insert into public.hotel_nid_permissions (user_id, can_view, can_manage, can_bulk_export, granted_by)
    values (p_user, true, coalesce(p_manage, false), coalesce(p_export, false), auth.uid())
    on conflict (user_id) do update set can_view = true, can_manage = excluded.can_manage,
      can_bulk_export = excluded.can_bulk_export, granted_by = auth.uid(), granted_at = now();
  end if;
  perform public.hotel_nid_log(auth.uid(), 'admin', null, 'nid_permission_changed',
    jsonb_build_object('user_id', p_user, 'view', coalesce(p_view or p_manage or p_export, false), 'manage', coalesce(p_manage, false), 'export', coalesce(p_export, false)));
  return jsonb_build_object('status', 'ok');
end;
$$;

-- export jobs (generation runs in the authorized admin's browser; see ADMIN_MANUAL)
create or replace function public.hotel_nid_export_start(p_format text, p_employee_ids uuid[], p_filters jsonb, p_filename text)
returns uuid language plpgsql volatile security definer set search_path = '' as $$
declare v_id uuid; v_hours integer;
begin
  perform public.hotel_nid_require(case when p_format in ('single_pdf','single_jpg','report_xlsx','pending_list_xlsx') then 'view' else 'export' end);
  select export_expiry_hours into v_hours from public.hotel_nid_settings limit 1;
  insert into public.hotel_nid_export_jobs (requested_by, export_format, selected_employee_ids, filter_configuration,
                                            total_employees, output_filename, expires_at)
  values (auth.uid(), p_format, coalesce(p_employee_ids, '{}'), coalesce(p_filters, '{}'::jsonb),
          coalesce(cardinality(p_employee_ids), 0), left(p_filename, 160), now() + make_interval(hours => coalesce(v_hours, 24)))
  returning id into v_id;
  perform public.hotel_nid_log(auth.uid(), 'admin', null, 'nid_export_started',
    jsonb_build_object('job_id', v_id, 'format', p_format, 'employees', coalesce(cardinality(p_employee_ids), 0)));
  return v_id;
end;
$$;

create or replace function public.hotel_nid_export_update(p_job uuid, p_processed integer, p_status text, p_errors jsonb, p_temp_path text default null)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare j public.hotel_nid_export_jobs;
begin
  perform public.hotel_nid_require('view');
  select * into j from public.hotel_nid_export_jobs where id = p_job for update;
  if j.id is null or j.requested_by <> auth.uid() then raise exception 'not_authorized' using errcode = '42501'; end if;
  if p_temp_path is not null and p_temp_path not like 'jobs/' || p_job::text || '/%' then raise exception 'invalid_path' using errcode = '22023'; end if;
  update public.hotel_nid_export_jobs set
    processed_employees = greatest(0, coalesce(p_processed, processed_employees)),
    export_status = coalesce(p_status, export_status),
    error_summary = coalesce(p_errors, error_summary),
    temporary_storage_path = coalesce(p_temp_path, temporary_storage_path),
    completed_at = case when coalesce(p_status, export_status) <> 'running' then now() else completed_at end
  where id = p_job;
  if p_status is not null and p_status <> 'running' then
    perform public.hotel_nid_log(auth.uid(), 'admin', null, 'nid_export_' || p_status,
      jsonb_build_object('job_id', p_job, 'processed', p_processed, 'errors', coalesce(jsonb_array_length(case when jsonb_typeof(p_errors) = 'array' then p_errors end), 0)));
  end if;
  return jsonb_build_object('status', 'ok');
end;
$$;

create or replace function public.hotel_nid_export_list()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.hotel_nid_require('view');
  return coalesce((select jsonb_agg(to_jsonb(j) - 'selected_employee_ids' || jsonb_build_object(
            'requested_by_name', (select coalesce(a.full_name, a.email) from public.admin_profiles a where a.user_id = j.requested_by))
          order by j.created_at desc)
     from (select * from public.hotel_nid_export_jobs order by created_at desc limit 50) j), '[]'::jsonb);
end;
$$;

-- marks expired jobs; returns the temporary files the caller must delete from hotel-nid-exports
create or replace function public.hotel_nid_export_expire()
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v jsonb;
begin
  perform public.hotel_nid_require('view');
  with x as (
    update public.hotel_nid_export_jobs set export_status = 'expired'
     where expires_at < now() and export_status <> 'expired' and export_status <> 'running'
    returning temporary_storage_path)
  select coalesce(jsonb_agg(temporary_storage_path) filter (where temporary_storage_path is not null), '[]'::jsonb) into v from x;
  -- abandoned running jobs (browser closed) are closed after 6 hours
  update public.hotel_nid_export_jobs set export_status = 'failed', completed_at = now(),
    error_summary = coalesce(error_summary, '[]'::jsonb) || '[{"error":"abandoned"}]'::jsonb
   where export_status = 'running' and created_at < now() - interval '6 hours';
  return v;
end;
$$;

create or replace function public.hotel_nid_access_log_list(p_limit integer default 200)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.hotel_nid_require('view');
  return coalesce((select jsonb_agg(jsonb_build_object('created_at', l.created_at, 'action', l.action, 'actor_type', l.actor_type,
            'actor', (select coalesce(a.full_name, a.email) from public.admin_profiles a where a.user_id = l.actor_id),
            'employee_code', e.employee_code, 'full_name', e.full_name, 'designation', e.designation, 'details', l.details) order by l.created_at desc)
     from (select * from public.hotel_nid_access_logs order by created_at desc limit least(greatest(p_limit, 1), 2000)) l
     left join public.employees e on e.id = l.employee_id), '[]'::jsonb);
end;
$$;

-- public, non-sensitive module settings for the homepage / upload page
create or replace function public.public_hotel_nid_settings()
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('module_enabled', module_enabled, 'open_at', submission_open_at, 'deadline', submission_deadline,
           'max_file_size_mb', max_file_size_mb, 'allow_replacement', allow_replacement, 'server_time', now())
    from public.hotel_nid_settings limit 1;
$$;

-- ---------------------------------------------------------------------
-- 6. Storage: private NID bucket (no client policies) + private export bucket
-- ---------------------------------------------------------------------
do $$
begin
  if exists (select 1 from information_schema.tables where table_schema = 'storage' and table_name = 'buckets') then
    insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    values ('hotel-nid-documents', 'hotel-nid-documents', false, 20971520, array['image/jpeg','image/png','application/pdf'])
    on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;
    insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    values ('hotel-nid-exports', 'hotel-nid-exports', false, 52428800,
            array['application/pdf','application/zip','application/vnd.openxmlformats-officedocument.spreadsheetml.sheet','text/csv'])
    on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

    execute 'drop policy if exists hotel_nid_exports_insert on storage.objects';
    execute 'create policy hotel_nid_exports_insert on storage.objects for insert to authenticated with check (bucket_id = ''hotel-nid-exports'' and (storage.foldername(name))[1] = ''jobs'' and (select public.hotel_nid_access(''export'')))';
    execute 'drop policy if exists hotel_nid_exports_select on storage.objects';
    execute 'create policy hotel_nid_exports_select on storage.objects for select to authenticated using (bucket_id = ''hotel-nid-exports'' and (select public.hotel_nid_access(''export'')))';
    execute 'drop policy if exists hotel_nid_exports_delete on storage.objects';
    execute 'create policy hotel_nid_exports_delete on storage.objects for delete to authenticated using (bucket_id = ''hotel-nid-exports'' and (select public.hotel_nid_access(''export'')))';
  end if;
end $$;

-- ---------------------------------------------------------------------
-- 7. Privileges for the NEW functions only (deny by default)
-- ---------------------------------------------------------------------
revoke all on function public.hotel_nid_user_access(uuid, text)                       from public, anon, authenticated;
revoke all on function public.hotel_nid_access(text)                                  from public, anon, authenticated;
revoke all on function public.hotel_nid_require(text)                                 from public, anon, authenticated;
revoke all on function public.hotel_nid_my_access()                                   from public, anon, authenticated;
revoke all on function public.hotel_nid_log(uuid, text, uuid, text, jsonb)            from public, anon, authenticated;
revoke all on function public.hotel_nid_log_admin(uuid, text, jsonb)                  from public, anon, authenticated;
revoke all on function public.hotel_nid_status_label(text)                            from public, anon, authenticated;
revoke all on function public.hotel_nid_is_complete(text)                             from public, anon, authenticated;
revoke all on function public.hotel_nid_ensure_submission(uuid)                       from public, anon, authenticated;
revoke all on function public.hotel_nid_draft_status(uuid)                            from public, anon, authenticated;
revoke all on function public.hotel_nid_complete_internal(uuid)                       from public, anon, authenticated;
revoke all on function public.hotel_nid_state(uuid)                                   from public, anon, authenticated;
revoke all on function public.hotel_nid_employee_begin(text, text, text, text, text)  from public, anon, authenticated;
revoke all on function public.hotel_nid_session_employee(text)                        from public, anon, authenticated;
revoke all on function public.hotel_nid_register_upload(uuid, uuid, text, jsonb)      from public, anon, authenticated;
revoke all on function public.hotel_nid_employee_remove(uuid, text)                   from public, anon, authenticated;
revoke all on function public.hotel_nid_employee_submit(uuid)                         from public, anon, authenticated;
revoke all on function public.hotel_nid_doc_paths(uuid[])                             from public, anon, authenticated;
revoke all on function public.hotel_nid_purge(uuid)                                   from public, anon, authenticated;
revoke all on function public.hotel_nid_admin_list()                                  from public, anon, authenticated;
revoke all on function public.hotel_nid_admin_verify(uuid, text)                      from public, anon, authenticated;
revoke all on function public.hotel_nid_admin_request_resubmission(uuid, text)        from public, anon, authenticated;
revoke all on function public.hotel_nid_admin_set_remarks(uuid, text)                 from public, anon, authenticated;
revoke all on function public.hotel_nid_get_settings()                                from public, anon, authenticated;
revoke all on function public.hotel_nid_update_settings(jsonb)                        from public, anon, authenticated;
revoke all on function public.hotel_nid_list_permissions()                            from public, anon, authenticated;
revoke all on function public.hotel_nid_set_permission(uuid, boolean, boolean, boolean) from public, anon, authenticated;
revoke all on function public.hotel_nid_export_start(text, uuid[], jsonb, text)       from public, anon, authenticated;
revoke all on function public.hotel_nid_export_update(uuid, integer, text, jsonb, text) from public, anon, authenticated;
revoke all on function public.hotel_nid_export_list()                                 from public, anon, authenticated;
revoke all on function public.hotel_nid_export_expire()                               from public, anon, authenticated;
revoke all on function public.hotel_nid_access_log_list(integer)                      from public, anon, authenticated;
revoke all on function public.public_hotel_nid_settings()                             from public, anon, authenticated;

grant execute on function public.public_hotel_nid_settings()                          to anon, authenticated, service_role;
grant execute on function public.hotel_nid_access(text)                               to authenticated;
grant execute on function public.hotel_nid_my_access()                                to authenticated;
grant execute on function public.hotel_nid_log_admin(uuid, text, jsonb)               to authenticated;
grant execute on function public.hotel_nid_admin_list()                               to authenticated;
grant execute on function public.hotel_nid_admin_verify(uuid, text)                   to authenticated;
grant execute on function public.hotel_nid_admin_request_resubmission(uuid, text)     to authenticated;
grant execute on function public.hotel_nid_admin_set_remarks(uuid, text)              to authenticated;
grant execute on function public.hotel_nid_get_settings()                             to authenticated;
grant execute on function public.hotel_nid_update_settings(jsonb)                     to authenticated;
grant execute on function public.hotel_nid_list_permissions()                         to authenticated;
grant execute on function public.hotel_nid_set_permission(uuid, boolean, boolean, boolean) to authenticated;
grant execute on function public.hotel_nid_export_start(text, uuid[], jsonb, text)    to authenticated;
grant execute on function public.hotel_nid_export_update(uuid, integer, text, jsonb, text) to authenticated;
grant execute on function public.hotel_nid_export_list()                              to authenticated;
grant execute on function public.hotel_nid_export_expire()                            to authenticated;
grant execute on function public.hotel_nid_access_log_list(integer)                   to authenticated;

grant execute on function public.hotel_nid_user_access(uuid, text)                    to service_role;
grant execute on function public.hotel_nid_access(text)                               to service_role;
grant execute on function public.hotel_nid_log(uuid, text, uuid, text, jsonb)         to service_role;
grant execute on function public.hotel_nid_state(uuid)                                to service_role;
grant execute on function public.hotel_nid_employee_begin(text, text, text, text, text) to service_role;
grant execute on function public.hotel_nid_session_employee(text)                     to service_role;
grant execute on function public.hotel_nid_register_upload(uuid, uuid, text, jsonb)   to service_role;
grant execute on function public.hotel_nid_employee_remove(uuid, text)                to service_role;
grant execute on function public.hotel_nid_employee_submit(uuid)                      to service_role;
grant execute on function public.hotel_nid_doc_paths(uuid[])                          to service_role;
grant execute on function public.hotel_nid_purge(uuid)                                to service_role;
