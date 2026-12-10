-- Presisi7 | Fase 3 | Migration 0027
-- Daily and monthly (matrix) attendance reports. Both RPCs are role-scoped,
-- mask NIS outside admin/TU, and include students who have no attendance row
-- yet so an empty cell means "belum dicatat", not "tidak ada siswa".

-- ---------------------------------------------------------------------------
-- Laporan harian: satu baris per siswa aktif pada tanggal terpilih.
-- ---------------------------------------------------------------------------

create or replace function public.rpc_attendance_daily_report(
  p_date date,
  p_class_id uuid default null,
  p_search text default null,
  p_limit integer default 500,
  p_offset integer default 0
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_uid uuid := (select auth.uid());
  v_role public.app_role;
  v_correlation_id uuid := gen_random_uuid();
  v_search text := nullif(trim(coalesce(p_search, '')), '');
  v_limit integer := coalesce(p_limit, 500);
  v_offset integer := coalesce(p_offset, 0);
  v_day_type public.calendar_day_type;
  v_rows jsonb := '[]'::jsonb;
begin
  if v_uid is null then
    return presisi7_private.response(false, 'UNAUTHENTICATED', 'Sesi tidak valid.', '{}'::jsonb, v_correlation_id);
  end if;

  v_role := public.get_my_role();
  if v_role is null or v_role not in ('admin', 'petugas_tu', 'kepala_sekolah', 'wali_kelas', 'siswa') then
    return presisi7_private.response(false, 'FORBIDDEN', 'Anda tidak berwenang melihat laporan harian.', '{}'::jsonb, v_correlation_id);
  end if;

  if p_date is null then
    return presisi7_private.response(false, 'VALIDATION_ERROR', 'Tanggal laporan wajib diisi.', '{}'::jsonb, v_correlation_id);
  end if;

  if v_limit < 1 or v_limit > 1000 or v_offset < 0 then
    return presisi7_private.response(false, 'VALIDATION_ERROR', 'Limit 1-1000 dan offset tidak boleh negatif.', '{}'::jsonb, v_correlation_id);
  end if;

  if v_role = 'wali_kelas'
     and p_class_id is not null
     and not public.is_homeroom_teacher_for_class(p_class_id) then
    return presisi7_private.response(false, 'FORBIDDEN', 'Kelas bukan kelas binaan Anda.', '{}'::jsonb, v_correlation_id);
  end if;

  select cal.day_type into v_day_type
  from public.school_calendar cal
  where cal.calendar_date = p_date;

  select coalesce(jsonb_agg(to_jsonb(t) order by t.class_name, t.student_name), '[]'::jsonb)
    into v_rows
  from (
    select
      s.id as student_id,
      s.full_name as student_name,
      presisi7_private.mask_nis(s.nis, v_role) as nis,
      cl.id as class_id,
      coalesce(cl.name, '-') as class_name,
      a.status::text as status,
      to_char(a.check_in_at at time zone 'Asia/Jakarta', 'HH24:MI') as check_in,
      to_char(a.check_out_at at time zone 'Asia/Jakarta', 'HH24:MI') as check_out,
      a.notes
    from (
      select distinct on (e.student_id) e.student_id, e.class_id
      from public.student_enrollments e
      where e.effective_from <= p_date
        and (e.effective_to is null or e.effective_to >= p_date)
        and (p_class_id is null or e.class_id = p_class_id)
        and (v_role <> 'wali_kelas' or public.is_homeroom_teacher_for_class(e.class_id))
      order by e.student_id, e.effective_from desc
    ) en
    join public.students s on s.id = en.student_id
    left join public.classes cl on cl.id = en.class_id
    left join public.attendance a
      on a.student_id = en.student_id
     and a.attendance_date = p_date
    where (s.is_active or a.id is not null)
      and (
        v_search is null
        or s.full_name ilike '%' || v_search || '%'
        or s.nis ilike '%' || v_search || '%'
      )
      and (v_role <> 'siswa' or public.is_own_student(s.id))
    order by cl.name, s.full_name
    limit v_limit
    offset v_offset
  ) t;

  return presisi7_private.response(
    true,
    'ATTENDANCE_DAILY_REPORT',
    'Laporan harian berhasil diambil.',
    jsonb_build_object(
      'date', p_date,
      'class_id', p_class_id,
      'day_type', v_day_type,
      'rows', v_rows,
      'total', jsonb_array_length(v_rows),
      'limit', v_limit,
      'offset', v_offset
    ),
    v_correlation_id
  );
end;
$$;

revoke all on function public.rpc_attendance_daily_report(date, uuid, text, integer, integer) from public, anon;
grant execute on function public.rpc_attendance_daily_report(date, uuid, text, integer, integer) to authenticated;

-- ---------------------------------------------------------------------------
-- Laporan bulanan: matriks siswa x tanggal (1..N sesuai jumlah hari bulan).
-- ---------------------------------------------------------------------------

create or replace function public.rpc_attendance_monthly_report(
  p_month date,
  p_class_id uuid default null,
  p_search text default null,
  p_limit integer default 500,
  p_offset integer default 0
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_uid uuid := (select auth.uid());
  v_role public.app_role;
  v_correlation_id uuid := gen_random_uuid();
  v_search text := nullif(trim(coalesce(p_search, '')), '');
  v_limit integer := coalesce(p_limit, 500);
  v_offset integer := coalesce(p_offset, 0);
  v_start date;
  v_end date;
  v_days integer;
  v_formula text := 'hadir_plus_terlambat';
  v_rows jsonb := '[]'::jsonb;
  v_day_types jsonb := '{}'::jsonb;
begin
  if v_uid is null then
    return presisi7_private.response(false, 'UNAUTHENTICATED', 'Sesi tidak valid.', '{}'::jsonb, v_correlation_id);
  end if;

  v_role := public.get_my_role();
  if v_role is null or v_role not in ('admin', 'petugas_tu', 'kepala_sekolah', 'wali_kelas', 'siswa') then
    return presisi7_private.response(false, 'FORBIDDEN', 'Anda tidak berwenang melihat laporan bulanan.', '{}'::jsonb, v_correlation_id);
  end if;

  if p_month is null then
    return presisi7_private.response(false, 'VALIDATION_ERROR', 'Bulan laporan wajib diisi.', '{}'::jsonb, v_correlation_id);
  end if;

  if extract(year from p_month) < 2000 or extract(year from p_month) > 2100 then
    return presisi7_private.response(false, 'VALIDATION_ERROR', 'Tahun laporan di luar rentang yang didukung.', '{}'::jsonb, v_correlation_id);
  end if;

  if v_limit < 1 or v_limit > 1000 or v_offset < 0 then
    return presisi7_private.response(false, 'VALIDATION_ERROR', 'Limit 1-1000 dan offset tidak boleh negatif.', '{}'::jsonb, v_correlation_id);
  end if;

  if v_role = 'wali_kelas'
     and p_class_id is not null
     and not public.is_homeroom_teacher_for_class(p_class_id) then
    return presisi7_private.response(false, 'FORBIDDEN', 'Kelas bukan kelas binaan Anda.', '{}'::jsonb, v_correlation_id);
  end if;

  v_start := date_trunc('month', p_month)::date;
  v_end := (v_start + interval '1 month' - interval '1 day')::date;
  v_days := extract(day from v_end)::integer;

  select ss.attendance_formula into v_formula
  from public.school_settings ss
  where ss.id = 1;

  select coalesce(jsonb_object_agg(to_char(cal.calendar_date, 'YYYY-MM-DD'), cal.day_type::text), '{}'::jsonb)
    into v_day_types
  from public.school_calendar cal
  where cal.calendar_date between v_start and v_end;

  select coalesce(jsonb_agg(to_jsonb(t) order by t.class_name, t.student_name), '[]'::jsonb)
    into v_rows
  from (
    select
      s.id as student_id,
      s.full_name as student_name,
      presisi7_private.mask_nis(s.nis, v_role) as nis,
      cl.id as class_id,
      coalesce(cl.name, '-') as class_name,
      coalesce(
        jsonb_object_agg(extract(day from a.attendance_date)::text, a.status::text)
          filter (where a.id is not null),
        '{}'::jsonb
      ) as statuses,
      (count(a.id) filter (where a.status = 'hadir'))::integer as hadir,
      (count(a.id) filter (where a.status = 'terlambat'))::integer as terlambat,
      (count(a.id) filter (where a.status = 'izin'))::integer as izin,
      (count(a.id) filter (where a.status = 'sakit'))::integer as sakit,
      (count(a.id) filter (where a.status = 'alpa'))::integer as alpa,
      (count(a.id) filter (where a.status = 'bolos'))::integer as bolos,
      count(a.id)::integer as recorded,
      round(
        100.0 * (
          count(a.id) filter (where a.status = 'hadir')
          + case when v_formula = 'hadir_plus_terlambat'
              then count(a.id) filter (where a.status = 'terlambat')
              else 0
            end
        )::numeric / nullif(count(a.id), 0),
        1
      ) as attendance_rate
    from (
      select distinct on (e.student_id) e.student_id, e.class_id
      from public.student_enrollments e
      where e.effective_from <= v_end
        and (e.effective_to is null or e.effective_to >= v_start)
        and (p_class_id is null or e.class_id = p_class_id)
        and (v_role <> 'wali_kelas' or public.is_homeroom_teacher_for_class(e.class_id))
      order by e.student_id, e.effective_from desc
    ) en
    join public.students s on s.id = en.student_id
    left join public.classes cl on cl.id = en.class_id
    left join public.attendance a
      on a.student_id = en.student_id
     and a.attendance_date between v_start and v_end
    where (
        v_search is null
        or s.full_name ilike '%' || v_search || '%'
        or s.nis ilike '%' || v_search || '%'
      )
      and (v_role <> 'siswa' or public.is_own_student(s.id))
    group by s.id, s.full_name, s.nis, cl.id, cl.name, s.is_active
    having (s.is_active or count(a.id) > 0)
    order by cl.name, s.full_name
    limit v_limit
    offset v_offset
  ) t;

  return presisi7_private.response(
    true,
    'ATTENDANCE_MONTHLY_REPORT',
    'Laporan bulanan berhasil diambil.',
    jsonb_build_object(
      'month', to_char(v_start, 'YYYY-MM'),
      'start_date', v_start,
      'end_date', v_end,
      'days', v_days,
      'class_id', p_class_id,
      'rows', v_rows,
      'day_types', v_day_types,
      'total', jsonb_array_length(v_rows),
      'limit', v_limit,
      'offset', v_offset
    ),
    v_correlation_id
  );
end;
$$;

revoke all on function public.rpc_attendance_monthly_report(date, uuid, text, integer, integer) from public, anon;
grant execute on function public.rpc_attendance_monthly_report(date, uuid, text, integer, integer) to authenticated;
