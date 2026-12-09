-- ============================================================================
-- PRESISI7 — INITIAL DATABASE SCHEMA (PostgreSQL / Supabase)
-- Zona Waktu Operasional: Asia/Jakarta (WIB)
-- ============================================================================

-- 1. EXTENSIONS
create extension if not exists "pgcrypto";

-- 2. ENUMS
create type public.app_role as enum (
  'admin',
  'kepala_sekolah',
  'petugas_tu',
  'petugas_piket',
  'wali_kelas',
  'siswa'
);

create type public.attendance_status as enum (
  'hadir',
  'terlambat',
  'izin',
  'sakit',
  'alpa',
  'bolos'
);

create type public.attendance_event_type as enum (
  'check_in',
  'check_out',
  'manual_entry',
  'correction',
  'auto_alpa',
  'request_approved'
);

create type public.attendance_source as enum (
  'qr_scan',
  'manual',
  'system',
  'request'
);

create type public.request_type as enum ('izin', 'sakit');
create type public.request_status as enum ('pending', 'approved', 'rejected');
create type public.calendar_day_type as enum ('holiday', 'no_school', 'special_schedule');

-- 3. CORE TABLES

-- 3.1 Pengaturan Sekolah (Singleton)
create table public.school_settings (
  id smallint primary key default 1 check (id = 1),
  school_name text not null default 'Sekolah Presisi7',
  school_level text not null default 'SMA' check (school_level in ('SD', 'SMP', 'SMA', 'SMK', 'LAINNYA')),
  logo_url text,
  default_alpa_cutoff_time time not null default '08:30:00',
  require_checkout_scan boolean not null default true,
  allow_student_leave_request boolean not null default true,
  attendance_formula text not null default 'hadir_plus_terlambat'
    check (attendance_formula in ('hadir_only', 'hadir_plus_terlambat')),
  updated_at timestamptz not null default now()
);

-- 3.2 Profil Pengguna (Terkait auth.users)
create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text not null,
  role public.app_role not null,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 3.3 Tahun Pelajaran
create table public.academic_years (
  id uuid primary key default gen_random_uuid(),
  name text not null unique, -- Contoh: '2026/2027'
  start_date date not null,
  end_date date not null,
  is_active boolean not null default false,
  created_at timestamptz not null default now(),
  check (end_date > start_date)
);

-- Pastikan hanya ada 1 tahun pelajaran aktif
create unique index idx_one_active_academic_year
  on public.academic_years (is_active) where (is_active = true);

-- 3.4 Kelas (Fleksibel SD 1-6, SMP 7-9, SMA/SMK 10-12)
create table public.classes (
  id uuid primary key default gen_random_uuid(),
  academic_year_id uuid not null references public.academic_years(id) on delete restrict,
  name text not null, -- Contoh: 'XI TKJ 1' atau '4A'
  grade_level smallint not null check (grade_level between 1 and 12),
  homeroom_teacher_id uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  unique (academic_year_id, name)
);

-- 3.5 Master Siswa
create table public.students (
  id uuid primary key default gen_random_uuid(),
  user_id uuid unique references public.profiles(id) on delete set null,
  nis text not null unique,
  nisn text unique,
  full_name text not null,
  gender char(1) check (gender in ('L', 'P')),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 3.6 Penempatan Kelas Siswa (Enrollment per Tahun Pelajaran)
create table public.student_enrollments (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null references public.students(id) on delete restrict,
  class_id uuid not null references public.classes(id) on delete restrict,
  academic_year_id uuid not null references public.academic_years(id) on delete restrict,
  is_active boolean not null default true,
  enrolled_at timestamptz not null default now(),
  unique (student_id, academic_year_id)
);

-- 3.7 Token QR Siswa (Hanya menyimpan SHA-256 hash)
create table public.qr_tokens (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null references public.students(id) on delete cascade,
  token_hash text not null unique,
  issued_by uuid references public.profiles(id) on delete set null,
  issued_at timestamptz not null default now(),
  revoked_at timestamptz,
  revoked_by uuid references public.profiles(id) on delete set null,
  revoke_reason text
);

create index idx_qr_tokens_active_hash
  on public.qr_tokens (token_hash) where (revoked_at is null);

-- 3.8 Perangkat Pemindai (Device Binding)
create table public.devices (
  id uuid primary key default gen_random_uuid(),
  name text not null, -- Contoh: 'Tablet Piket Gerbang Utama'
  location text,
  device_code text not null unique, -- Kode pairing rahasia
  is_active boolean not null default true,
  last_seen_at timestamptz,
  created_at timestamptz not null default now()
);

-- 3.9 Jadwal Kehadiran (Default Sekolah & Override per Kelas)
create table public.schedules (
  id uuid primary key default gen_random_uuid(),
  class_id uuid references public.classes(id) on delete cascade, -- NULL = default sekolah
  day_of_week smallint not null check (day_of_week between 1 and 7), -- 1=Senin .. 7=Minggu
  check_in_start time not null,
  on_time_until time not null,
  late_grace_minutes smallint not null default 0 check (late_grace_minutes >= 0),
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

create unique index idx_schedules_unique_default
  on public.schedules (day_of_week) where (class_id is null);
create unique index idx_schedules_unique_class
  on public.schedules (class_id, day_of_week) where (class_id is not null);

-- 3.10 Kalender Sekolah (Libur / Tanpa KBM / Jadwal Khusus)
create table public.school_calendar (
  id uuid primary key default gen_random_uuid(),
  calendar_date date not null unique,
  day_type public.calendar_day_type not null,
  description text not null,
  schedule_id uuid references public.schedules(id) on delete set null,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);

-- 3.11 Pengajuan Izin / Sakit
create table public.attendance_requests (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null references public.students(id) on delete restrict,
  request_type public.request_type not null,
  start_date date not null,
  end_date date not null,
  reason text not null check (char_length(trim(reason)) >= 5),
  attachment_path text, -- Path pada Storage bucket privat 'leave-attachments'
  status public.request_status not null default 'pending',
  submitted_by uuid not null references public.profiles(id) on delete restrict,
  reviewed_by uuid references public.profiles(id) on delete set null,
  reviewed_at timestamptz,
  review_notes text,
  created_at timestamptz not null default now(),
  check (end_date >= start_date)
);

-- 3.12 Rekap Kehadiran Harian (NO DIRECT WRITE)
create table public.attendance (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null references public.students(id) on delete restrict,
  class_id uuid not null references public.classes(id) on delete restrict, -- Snapshot kelas
  academic_year_id uuid not null references public.academic_years(id) on delete restrict,
  attendance_date date not null,
  status public.attendance_status not null,
  check_in_at timestamptz,
  check_out_at timestamptz,
  attendance_request_id uuid references public.attendance_requests(id) on delete set null,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (student_id, attendance_date)
);

create index idx_attendance_date_class on public.attendance (attendance_date, class_id);
create index idx_attendance_student_date on public.attendance (student_id, attendance_date desc);

-- 3.13 Log Kejadian Kehadiran (Append-Only, NO DIRECT WRITE)
create table public.attendance_events (
  id uuid primary key default gen_random_uuid(),
  attendance_id uuid not null references public.attendance(id) on delete restrict,
  student_id uuid not null references public.students(id) on delete restrict,
  event_type public.attendance_event_type not null,
  source public.attendance_source not null,
  device_id uuid references public.devices(id) on delete set null,
  actor_id uuid references public.profiles(id) on delete set null,
  recorded_at timestamptz not null default now(),
  metadata jsonb default '{}'::jsonb
);

-- 3.14 Audit Logs (Append-Only, NO DIRECT WRITE)
create table public.audit_logs (
  id uuid primary key default gen_random_uuid(),
  actor_id uuid references public.profiles(id) on delete set null,
  action text not null,
  table_name text not null,
  record_id uuid,
  old_data jsonb,
  new_data jsonb,
  reason text,
  created_at timestamptz not null default now()
);

-- 4. HELPER FUNCTIONS UNTUK RLS
create or replace function public.get_my_role()
returns public.app_role
language sql stable security definer set search_path = public
as $$
  select role from public.profiles where id = auth.uid() and is_active = true;
$$;

-- 5. AKTIVASI RLS PADA SELURUH TABEL
alter table public.school_settings enable row level security;
alter table public.profiles enable row level security;
alter table public.academic_years enable row level security;
alter table public.classes enable row level security;
alter table public.students enable row level security;
alter table public.student_enrollments enable row level security;
alter table public.qr_tokens enable row level security;
alter table public.devices enable row level security;
alter table public.schedules enable row level security;
alter table public.school_calendar enable row level security;
alter table public.attendance_requests enable row level security;
alter table public.attendance enable row level security;
alter table public.attendance_events enable row level security;
alter table public.audit_logs enable row level security;

-- Catatan: Policy SELECT per peran dan kebijakan Storage 'leave-attachments'
-- akan ditempatkan pada bagian akhir migrasi ini atau file 0002_rls_and_rpcs.sql.
-- Tabel attendance, attendance_events, dan audit_logs SENGAJA tidak memiliki
-- policy INSERT/UPDATE/DELETE agar semua mutasi wajib lewat RPC SECURITY DEFINER.