-- =====================================================================
-- Furoclav Celebration 2026 — 01: core schema
-- Runs on Supabase PostgreSQL (15+). Safe to run once on a fresh project.
-- =====================================================================

create schema if not exists extensions;
create extension if not exists pgcrypto with schema extensions;

-- ---------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------
-- Employee codes are TEXT. Leading zeros are preserved, case is preserved,
-- and ALL whitespace is removed (so " 00123 " and "00 123" both become "00123").
create or replace function public.normalize_employee_code(p_code text)
returns text
language sql
immutable
set search_path = ''
as $$
  select regexp_replace(coalesce(p_code, ''), '\s+', '', 'g');
$$;

-- Trims, collapses inner whitespace and strips control characters.
create or replace function public.clean_text(p_value text)
returns text
language sql
immutable
set search_path = ''
as $$
  select nullif(btrim(regexp_replace(regexp_replace(coalesce(p_value, ''), '[[:cntrl:]]', ' ', 'g'), '\s+', ' ', 'g')), '');
$$;

create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

-- ---------------------------------------------------------------------
-- employees
-- ---------------------------------------------------------------------
create table if not exists public.employees (
  id            uuid primary key default gen_random_uuid(),
  employee_code text not null,
  full_name     text not null,
  designation   text not null,
  region_name   text not null,
  is_active     boolean not null default true,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  constraint employees_employee_code_key unique (employee_code),
  constraint employees_code_format  check (employee_code ~ '^[A-Za-z0-9._/-]{1,32}$'),
  constraint employees_name_len     check (char_length(full_name)   between 1 and 120),
  constraint employees_desig_len    check (char_length(designation) between 1 and 80),
  constraint employees_region_len   check (char_length(region_name) between 1 and 80)
);

create or replace function public.employees_normalize()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.employee_code := public.normalize_employee_code(new.employee_code);
  new.full_name     := public.clean_text(new.full_name);
  new.designation   := public.clean_text(new.designation);
  new.region_name   := public.clean_text(new.region_name);
  return new;
end;
$$;

drop trigger if exists trg_employees_normalize on public.employees;
create trigger trg_employees_normalize
  before insert or update on public.employees
  for each row execute function public.employees_normalize();

drop trigger if exists trg_employees_updated_at on public.employees;
create trigger trg_employees_updated_at
  before update on public.employees
  for each row execute function public.set_updated_at();

create index if not exists employees_region_idx      on public.employees (region_name);
create index if not exists employees_designation_idx on public.employees (designation);

-- ---------------------------------------------------------------------
-- employee_verification  (PIN hashes — never readable by any client)
-- ---------------------------------------------------------------------
create table if not exists public.employee_verification (
  employee_id     uuid primary key references public.employees (id) on delete cascade,
  pin_hash        text,
  pin_set_at      timestamptz,
  failed_attempts integer not null default 0,
  locked_until    timestamptz
);

-- ---------------------------------------------------------------------
-- tshirt_submissions  (one active registration per employee)
-- ---------------------------------------------------------------------
create table if not exists public.tshirt_submissions (
  id                uuid primary key default gen_random_uuid(),
  employee_id       uuid not null references public.employees (id) on delete cascade,
  size              text not null,
  submitted_at      timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  submission_status text not null default 'submitted',
  constraint tshirt_submissions_employee_id_key unique (employee_id),
  constraint tshirt_submissions_size_check check (size in ('S','M','L','XL','XXL','XXXL')),
  constraint tshirt_submissions_status_check check (submission_status in
    ('submitted','employee_updated','admin_corrected','admin_imported'))
);

drop trigger if exists trg_tshirt_submissions_updated_at on public.tshirt_submissions;
create trigger trg_tshirt_submissions_updated_at
  before update on public.tshirt_submissions
  for each row execute function public.set_updated_at();

create index if not exists tshirt_submissions_size_idx on public.tshirt_submissions (size);

-- ---------------------------------------------------------------------
-- admin_profiles  (linked to Supabase Auth users)
-- ---------------------------------------------------------------------
create table if not exists public.admin_profiles (
  user_id    uuid primary key references auth.users (id) on delete cascade,
  email      text,
  full_name  text,
  role       text not null default 'admin',
  is_active  boolean not null default true,
  created_at timestamptz not null default now(),
  constraint admin_profiles_role_check check (role in ('super_admin','admin','viewer'))
);

-- ---------------------------------------------------------------------
-- campaign_settings  (single row)
-- ---------------------------------------------------------------------
create table if not exists public.campaign_settings (
  id                      uuid primary key default gen_random_uuid(),
  singleton               boolean not null default true,
  campaign_title          text not null default 'Furoclav Celebration 2026',
  campaign_message        text not null default 'We Are Coming to Celebrate!',
  tagline                 text not null default 'Celebrate Success. Create Memories. Together.',
  destination             text not null default 'Cox''s Bazar',
  event_start_date        timestamptz not null default '2026-12-14 00:00:00+06',
  event_end_date          timestamptz not null default '2026-12-16 00:00:00+06',
  registration_open       boolean not null default true,
  registration_open_date  timestamptz,
  registration_deadline   timestamptz,
  allow_size_update       boolean not null default false,
  verification_mode       text not null default 'pin',
  analytics_enabled       boolean not null default true,
  profile_frame_url       text,
  timeline_frame_url      text,
  tshirt_image_url        text,
  size_chart_url          text,
  homepage_announcement   text,
  updated_at              timestamptz not null default now(),
  updated_by              uuid,
  constraint campaign_settings_singleton_key unique (singleton),
  constraint campaign_settings_singleton_true check (singleton),
  constraint campaign_settings_verification_check check (verification_mode in ('none','pin')),
  constraint campaign_settings_dates_check check (event_end_date > event_start_date)
);

drop trigger if exists trg_campaign_settings_updated_at on public.campaign_settings;
create trigger trg_campaign_settings_updated_at
  before update on public.campaign_settings
  for each row execute function public.set_updated_at();

insert into public.campaign_settings (singleton) values (true)
on conflict (singleton) do nothing;

-- ---------------------------------------------------------------------
-- audit_logs
-- ---------------------------------------------------------------------
create table if not exists public.audit_logs (
  id          uuid primary key default gen_random_uuid(),
  actor_id    uuid,                       -- null for public (employee) actions
  actor_type  text not null default 'system',
  employee_id uuid,                       -- no FK: history must survive employee deletion
  action_type text not null,
  old_value   jsonb,
  new_value   jsonb,
  created_at  timestamptz not null default now()
);
create index if not exists audit_logs_created_idx  on public.audit_logs (created_at desc);
create index if not exists audit_logs_employee_idx on public.audit_logs (employee_id);

-- ---------------------------------------------------------------------
-- campaign_analytics  (anonymous daily counters only)
-- ---------------------------------------------------------------------
create table if not exists public.campaign_analytics (
  event_type  text not null,
  event_date  date not null default ((now() at time zone 'Asia/Dhaka')::date),
  event_count integer not null default 0,
  primary key (event_type, event_date),
  constraint campaign_analytics_type_check check (event_type in
    ('profile_generated','timeline_generated'))
);

-- ---------------------------------------------------------------------
-- rate_limits  (fixed-window counters for abuse protection)
-- ---------------------------------------------------------------------
create table if not exists public.rate_limits (
  bucket       text not null,
  window_start timestamptz not null,
  hits         integer not null default 0,
  primary key (bucket, window_start)
);
