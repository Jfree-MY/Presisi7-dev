-- Presisi7 | Fase 1 | Migration 0001
-- Baseline schema. Business decisions DEC-01..DEC-06 approved with PRD defaults.
create extension if not exists pgcrypto with schema extensions;
create extension if not exists btree_gist with schema extensions;

create type public.app_role as enum ('admin','kepala_sekolah','petugas_tu','petugas_piket','wali_kelas','siswa');
create type public.attendance_status as enum ('hadir','terlambat','izin','sakit','alpa','bolos');
create type public.attendance_event_type as enum ('check_in','check_out','manual_entry','correction','auto_alpa','request_approved');
create type public.attendance_source as enum ('qr_scan','manual','system','request');
create type public.request_type as enum ('izin','sakit');
create type public.request_status as enum ('pending','approved','rejected');
create type public.calendar_day_type as enum ('holiday','no_school','special_schedule');

create table public.school_settings (
  id smallint primary key default 1 check (id = 1),
  school_name text not null default 'Sekolah Presisi7' check (char_length(trim(school_name)) between 2 and 160),
  school_level text not null default 'SMA' check (school_level in ('SD','SMP','SMA','SMK','LAINNYA')),
  logo_url text,
  default_alpa_cutoff_time time not null default '08:30:00',
  require_checkout_scan boolean not null default true,
  allow_student_leave_request boolean not null default true,
  attendance_formula text not null default 'hadir_plus_terlambat' check (attendance_formula in ('hadir_only','hadir_plus_terlambat')),
  policy_version integer not null default 1 check (policy_version > 0),
  updated_at timestamptz not null default now()
);
insert into public.school_settings (id) values (1) on conflict (id) do nothing;

create table public.profiles (
  id uuid primary key references auth.users(id) on delete restrict,
  full_name text not null check (char_length(trim(full_name)) between 2 and 160),
  role public.app_role not null,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.academic_years (
  id uuid primary key default gen_random_uuid(),
  name text not null unique check (char_length(trim(name)) between 4 and 32),
  start_date date not null,
  end_date date not null,
  is_active boolean not null default false,
  created_at timestamptz not null default now(),
  constraint academic_year_dates_valid check (end_date > start_date),
  constraint academic_year_range_no_overlap exclude using gist (daterange(start_date, end_date, '[]') with &&)
);
create unique index academic_years_one_active_idx on public.academic_years (is_active) where is_active;

create table public.classes (
  id uuid primary key default gen_random_uuid(),
  academic_year_id uuid not null references public.academic_years(id) on delete restrict,
  name text not null check (char_length(trim(name)) between 1 and 80),
  grade_level smallint not null check (grade_level between 1 and 12),
  homeroom_teacher_id uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  unique (academic_year_id, name),
  unique (id, academic_year_id)
);

create table public.students (
  id uuid primary key default gen_random_uuid(),
  user_id uuid unique references public.profiles(id) on delete set null,
  nis text not null unique check (char_length(trim(nis)) between 1 and 40),
  nisn text unique check (nisn is null or char_length(trim(nisn)) between 1 and 30),
  full_name text not null check (char_length(trim(full_name)) between 2 and 160),
  gender char(1) check (gender in ('L','P')),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index students_nis_case_insensitive_idx on public.students (lower(nis));

create table public.student_enrollments (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null references public.students(id) on delete restrict,
  class_id uuid not null,
  academic_year_id uuid not null,
  is_active boolean not null default true,
  enrolled_at timestamptz not null default now(),
  constraint enrollment_class_year_fk foreign key (class_id, academic_year_id) references public.classes(id, academic_year_id) on delete restrict
);
create unique index student_enrollments_one_active_per_year_idx
  on public.student_enrollments(student_id, academic_year_id) where is_active;

create table public.qr_tokens (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null references public.students(id) on delete restrict,
  token_hash text not null unique check (token_hash ~ '^[a-f0-9]{64}$'),
  issued_by uuid references public.profiles(id) on delete set null,
  issued_at timestamptz not null default now(),
  revoked_at timestamptz,
  revoked_by uuid references public.profiles(id) on delete set null,
  revoke_reason text,
  constraint qr_revoke_metadata_consistent check ((revoked_at is null and revoked_by is null and revoke_reason is null) or (revoked_at is not null and char_length(trim(coalesce(revoke_reason,''))) >= 5))
);
create unique index qr_tokens_one_active_per_student_idx on public.qr_tokens(student_id) where revoked_at is null;

create table public.devices (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(trim(name)) between 2 and 100),
  location text,
  device_secret_hash text not null check (device_secret_hash ~ '^[a-f0-9]{64}$'),
  is_active boolean not null default true,
  paired_at timestamptz not null default now(),
  revoked_at timestamptz,
  revoked_by uuid references public.profiles(id) on delete set null,
  last_seen_at timestamptz,
  created_at timestamptz not null default now(),
  constraint device_revocation_consistent check ((revoked_at is null and is_active) or (revoked_at is not null and not is_active))
);

create table public.schedules (
  id uuid primary key default gen_random_uuid(),
  class_id uuid references public.classes(id) on delete restrict,
  day_of_week smallint not null check (day_of_week between 1 and 7),
  check_in_start time not null,
  on_time_until time not null,
  late_grace_minutes smallint not null default 0 check (late_grace_minutes between 0 and 180),
  check_in_end time not null,
  check_out_start time not null,
  check_out_end time not null,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  check (check_in_start <= on_time_until),
  check (on_time_until <= check_in_end),
  check (check_in_end < check_out_start),
  check (check_out_start <= check_out_end)
);
create unique index schedules_unique_default_day_idx on public.schedules(day_of_week) where class_id is null and is_active;
create unique index schedules_unique_class_day_idx on public.schedules(class_id, day_of_week) where class_id is not null and is_active;

create table public.school_calendar (
  id uuid primary key default gen_random_uuid(),
  calendar_date date not null unique,
  day_type public.calendar_day_type not null,
  description text not null check (char_length(trim(description)) between 2 and 300),
  schedule_id uuid references public.schedules(id) on delete restrict,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  check ((day_type = 'special_schedule' and schedule_id is not null) or (day_type <> 'special_schedule' and schedule_id is null))
);

create table public.attendance_requests (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null references public.students(id) on delete restrict,
  request_type public.request_type not null,
  start_date date not null,
  end_date date not null,
  reason text not null check (char_length(trim(reason)) >= 5),
  attachment_path text,
  status public.request_status not null default 'pending',
  submitted_by uuid not null references public.profiles(id) on delete restrict,
  reviewed_by uuid references public.profiles(id) on delete restrict,
  reviewed_at timestamptz,
  review_notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (end_date >= start_date),
  check ((status = 'pending' and reviewed_by is null and reviewed_at is null) or (status <> 'pending' and reviewed_by is not null and reviewed_at is not null))
);

create table public.attendance (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null references public.students(id) on delete restrict,
  class_id uuid not null,
  academic_year_id uuid not null,
  attendance_date date not null,
  status public.attendance_status not null,
  check_in_at timestamptz,
  check_out_at timestamptz,
  attendance_request_id uuid references public.attendance_requests(id) on delete restrict,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint attendance_class_year_fk foreign key (class_id, academic_year_id) references public.classes(id, academic_year_id) on delete restrict,
  unique (student_id, attendance_date),
  unique (id, student_id),
  check (check_out_at is null or (check_in_at is not null and check_out_at >= check_in_at)),
  check ((status in ('izin','sakit','alpa','bolos') and check_in_at is null and check_out_at is null) or (status in ('hadir','terlambat') and check_in_at is not null))
);
create index attendance_date_class_idx on public.attendance(attendance_date, class_id);
create index attendance_student_date_idx on public.attendance(student_id, attendance_date desc);
create index attendance_status_date_idx on public.attendance(status, attendance_date);

create table public.attendance_events (
  id uuid primary key default gen_random_uuid(),
  attendance_id uuid not null,
  student_id uuid not null references public.students(id) on delete restrict,
  event_type public.attendance_event_type not null,
  source public.attendance_source not null,
  device_id uuid references public.devices(id) on delete restrict,
  actor_id uuid references public.profiles(id) on delete restrict,
  idempotency_key uuid not null,
  correlation_id uuid not null default gen_random_uuid(),
  recorded_at timestamptz not null default now(),
  metadata jsonb not null default '{}'::jsonb,
  constraint attendance_event_student_fk foreign key (attendance_id, student_id) references public.attendance(id, student_id) on delete restrict,
  unique (idempotency_key)
);
create index attendance_events_attendance_idx on public.attendance_events(attendance_id, recorded_at);

create table public.audit_logs (
  id uuid primary key default gen_random_uuid(),
  actor_id uuid references public.profiles(id) on delete restrict,
  actor_role_snapshot public.app_role,
  action text not null check (char_length(trim(action)) between 2 and 100),
  table_name text not null check (char_length(trim(table_name)) between 2 and 100),
  record_id uuid,
  old_data jsonb,
  new_data jsonb,
  reason text,
  correlation_id uuid not null default gen_random_uuid(),
  created_at timestamptz not null default now(),
  check (reason is null or char_length(trim(reason)) >= 5)
);
create index audit_logs_created_at_idx on public.audit_logs(created_at desc);
create index audit_logs_actor_created_idx on public.audit_logs(actor_id, created_at desc);
