-- Presisi7 | Fase 1 | Migration 0003
-- Deny-by-default table privileges. All mutations are reserved for audited RPCs added in Fase 2+.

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

alter table public.school_settings force row level security;
alter table public.profiles force row level security;
alter table public.academic_years force row level security;
alter table public.classes force row level security;
alter table public.students force row level security;
alter table public.student_enrollments force row level security;
alter table public.qr_tokens force row level security;
alter table public.devices force row level security;
alter table public.schedules force row level security;
alter table public.school_calendar force row level security;
alter table public.attendance_requests force row level security;
alter table public.attendance force row level security;
alter table public.attendance_events force row level security;
alter table public.audit_logs force row level security;

grant usage on schema public to authenticated;
revoke all on all tables in schema public from anon, authenticated;
revoke all on all sequences in schema public from anon, authenticated;

-- Read grants are column-aware where a table contains secrets or medical data.
grant select on public.school_settings, public.academic_years, public.classes, public.schedules, public.school_calendar to authenticated;
grant select (id, full_name, is_active, created_at, updated_at) on public.profiles to authenticated;
grant select (id, user_id, nis, nisn, full_name, gender, is_active, created_at, updated_at) on public.students to authenticated;
grant select on public.student_enrollments to authenticated;
grant select (id, student_id, request_type, start_date, end_date, reason, status, submitted_by, reviewed_by, reviewed_at, review_notes, created_at, updated_at) on public.attendance_requests to authenticated;
grant select on public.attendance to authenticated;
grant select on public.attendance_events to authenticated;
-- Audit log details are exposed through role-filtered RPCs only (implemented in Fase 2).
-- No table-level SELECT grant for qr_tokens or devices: hashes/secrets are never exposed to browser roles.
-- No direct INSERT/UPDATE/DELETE grants are given to authenticated or anon.

create policy school_settings_read_authenticated on public.school_settings
for select to authenticated using (public.is_active_user());

create policy profiles_read_allowed on public.profiles
for select to authenticated using (
  id = (select auth.uid())
  or public.get_my_role() in ('admin','petugas_tu')
);

create policy academic_years_read_active_users on public.academic_years
for select to authenticated using (public.is_active_user());

create policy classes_read_by_role on public.classes
for select to authenticated using (
  public.get_my_role() in ('admin','kepala_sekolah','petugas_tu','petugas_piket')
  or (public.get_my_role() = 'wali_kelas' and homeroom_teacher_id = (select auth.uid()))
  or (public.get_my_role() = 'siswa' and exists (
    select 1 from public.student_enrollments e
    join public.students s on s.id = e.student_id
    where e.class_id = classes.id and e.is_active = true and s.user_id = (select auth.uid())
  ))
);

create policy students_read_by_role on public.students
for select to authenticated using (
  public.get_my_role() in ('admin','petugas_tu')
  or (public.get_my_role() = 'wali_kelas' and public.is_homeroom_student(students.id))
  or (public.get_my_role() = 'siswa' and user_id = (select auth.uid()))
);

create policy enrollments_read_by_role on public.student_enrollments
for select to authenticated using (
  public.get_my_role() in ('admin','petugas_tu')
  or (public.get_my_role() = 'wali_kelas' and public.is_homeroom_teacher_for_class(class_id))
  or (public.get_my_role() = 'siswa' and public.is_own_student(student_id))
);

create policy schedules_read_active_users on public.schedules
for select to authenticated using (public.is_active_user());
create policy school_calendar_read_active_users on public.school_calendar
for select to authenticated using (public.is_active_user());

create policy attendance_read_by_role on public.attendance
for select to authenticated using (
  public.get_my_role() in ('admin','petugas_tu')
  or (public.get_my_role() = 'petugas_piket' and attendance_date = ((now() at time zone 'Asia/Jakarta')::date))
  or (public.get_my_role() = 'wali_kelas' and public.is_homeroom_teacher_for_class(class_id))
  or (public.get_my_role() = 'siswa' and public.is_own_student(student_id))
);

create policy attendance_events_read_by_role on public.attendance_events
for select to authenticated using (
  public.get_my_role() in ('admin','petugas_tu')
  or exists (
    select 1 from public.attendance a
    where a.id = attendance_events.attendance_id
      and public.get_my_role() = 'petugas_piket'
      and a.attendance_date = ((now() at time zone 'Asia/Jakarta')::date)
  )
  or exists (
    select 1 from public.attendance a
    where a.id = attendance_events.attendance_id
      and (
        (public.get_my_role() = 'wali_kelas' and public.is_homeroom_teacher_for_class(a.class_id))
        or (public.get_my_role() = 'siswa' and public.is_own_student(a.student_id))
      )
  )
);

create policy attendance_requests_read_by_role on public.attendance_requests
for select to authenticated using (
  public.get_my_role() in ('admin','petugas_tu')
  or (public.get_my_role() = 'wali_kelas' and public.is_homeroom_student(student_id))
  or (public.get_my_role() = 'siswa' and public.is_own_student(student_id))
);

create policy audit_logs_read_admin_tu on public.audit_logs
for select to authenticated using (public.get_my_role() = 'admin' or public.get_my_role() = 'petugas_tu');

-- Explicitly no policies on qr_tokens and devices. No direct DML policies exist on attendance,
-- attendance_events, or audit_logs. Privileged mutations will be implemented as reviewed RPCs.
