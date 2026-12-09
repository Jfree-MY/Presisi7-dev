-- Presisi7 | Fase 2 | Migration 0004
-- Effective-dated enrollments are required to resolve historical class snapshots
-- on the server. This migration is safe for the currently empty operational tables.

alter table public.student_enrollments
  add column effective_from date,
  add column effective_to date;

update public.student_enrollments e
set effective_from = greatest(
      ay.start_date,
      least(ay.end_date, (e.enrolled_at at time zone 'Asia/Jakarta')::date)
    ),
    effective_to = case
      when e.is_active then null
      else ay.end_date
    end
from public.academic_years ay
where ay.id = e.academic_year_id;

alter table public.student_enrollments
  alter column effective_from set default ((clock_timestamp() at time zone 'Asia/Jakarta')::date),
  alter column effective_from set not null,
  add constraint student_enrollments_effective_range_check
    check (effective_to is null or effective_to >= effective_from),
  add constraint student_enrollments_active_matches_open_range_check
    check (is_active = (effective_to is null));

-- A student may have only one effective class enrollment on any given date,
-- including historical enrollments that have already been closed.
alter table public.student_enrollments
  add constraint student_enrollments_no_effective_overlap
  exclude using gist (
    student_id extensions.gist_uuid_ops with =,
    daterange(effective_from, effective_to, '[]') with &&
  );

create unique index student_enrollments_one_open_per_student_idx
  on public.student_enrollments(student_id)
  where effective_to is null and is_active;

create index student_enrollments_effective_lookup_idx
  on public.student_enrollments(student_id, effective_from, effective_to)
  include (class_id, academic_year_id)
  where is_active;

create or replace function public.validate_student_enrollment_period()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_year_start date;
  v_year_end date;
begin
  select ay.start_date, ay.end_date
    into v_year_start, v_year_end
  from public.academic_years ay
  where ay.id = new.academic_year_id;

  if not found then
    raise exception using errcode = '23503', message = 'ACADEMIC_YEAR_NOT_FOUND';
  end if;

  if new.effective_from < v_year_start
     or new.effective_from > v_year_end
     or (new.effective_to is not null and new.effective_to > v_year_end) then
    raise exception using errcode = '23514', message = 'ENROLLMENT_OUTSIDE_ACADEMIC_YEAR';
  end if;

  if new.effective_to is not null and new.effective_to < new.effective_from then
    raise exception using errcode = '23514', message = 'INVALID_ENROLLMENT_PERIOD';
  end if;

  return new;
end;
$$;

create trigger student_enrollments_validate_period
before insert or update of student_id, class_id, academic_year_id, effective_from, effective_to, is_active
on public.student_enrollments
for each row execute function public.validate_student_enrollment_period();

revoke all on function public.validate_student_enrollment_period() from public, anon, authenticated;
