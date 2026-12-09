-- Presisi7 | Fase 1 | Migration 0002
-- Database integrity, updated_at, append-only enforcement, and safe helper functions.

create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = pg_catalog
as $$
begin
  new.updated_at := clock_timestamp();
  return new;
end;
$$;

create trigger profiles_set_updated_at before update on public.profiles
for each row execute function public.set_updated_at();
create trigger students_set_updated_at before update on public.students
for each row execute function public.set_updated_at();
create trigger school_settings_set_updated_at before update on public.school_settings
for each row execute function public.set_updated_at();
create trigger attendance_requests_set_updated_at before update on public.attendance_requests
for each row execute function public.set_updated_at();
create trigger attendance_set_updated_at before update on public.attendance
for each row execute function public.set_updated_at();

create or replace function public.prevent_append_only_mutation()
returns trigger
language plpgsql
set search_path = pg_catalog
as $$
begin
  raise exception using errcode = '55000', message = 'APPEND_ONLY_RECORD';
end;
$$;

create trigger attendance_events_append_only before update or delete on public.attendance_events
for each row execute function public.prevent_append_only_mutation();
create trigger audit_logs_append_only before update or delete on public.audit_logs
for each row execute function public.prevent_append_only_mutation();

create or replace function public.get_my_role()
returns public.app_role
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select p.role
  from public.profiles as p
  where p.id = (select auth.uid()) and p.is_active = true
  limit 1;
$$;

create or replace function public.is_active_user()
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select exists (
    select 1 from public.profiles p
    where p.id = (select auth.uid()) and p.is_active = true
  );
$$;

create or replace function public.is_admin_or_tu()
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select coalesce(public.get_my_role() in ('admin','petugas_tu'), false);
$$;

create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select coalesce(public.get_my_role() = 'admin', false);
$$;

create or replace function public.is_homeroom_teacher_for_class(p_class_id uuid)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select exists (
    select 1 from public.classes c
    where c.id = p_class_id and c.homeroom_teacher_id = (select auth.uid())
  );
$$;

create or replace function public.is_own_student(p_student_id uuid)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select exists (
    select 1 from public.students s
    where s.id = p_student_id and s.user_id = (select auth.uid())
  );
$$;

create or replace function public.is_homeroom_student(p_student_id uuid)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select exists (
    select 1
    from public.student_enrollments e
    join public.classes c on c.id = e.class_id and c.academic_year_id = e.academic_year_id
    where e.student_id = p_student_id
      and e.is_active = true
      and c.homeroom_teacher_id = (select auth.uid())
  );
$$;

-- Helper functions are only callable by authenticated sessions; service maintenance is handled separately.
revoke all on function public.get_my_role() from public, anon;
revoke all on function public.is_active_user() from public, anon;
revoke all on function public.is_admin_or_tu() from public, anon;
revoke all on function public.is_admin() from public, anon;
revoke all on function public.is_homeroom_teacher_for_class(uuid) from public, anon;
revoke all on function public.is_own_student(uuid) from public, anon;
revoke all on function public.is_homeroom_student(uuid) from public, anon;
grant execute on function public.get_my_role() to authenticated;
grant execute on function public.is_active_user() to authenticated;
grant execute on function public.is_admin_or_tu() to authenticated;
grant execute on function public.is_admin() to authenticated;
grant execute on function public.is_homeroom_teacher_for_class(uuid) to authenticated;
grant execute on function public.is_own_student(uuid) to authenticated;
grant execute on function public.is_homeroom_student(uuid) to authenticated;
