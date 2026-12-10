-- Presisi7 | Fase 3 | Migration 0026
-- Read models for the izin/sakit inbox and the attendance report page. Both
-- RPCs apply role scoping themselves so the browser never depends on RLS
-- alone, and NIS is masked for every role outside admin/TU.

create index if not exists attendance_requests_created_idx
  on public.attendance_requests (created_at desc);

create index if not exists attendance_requests_status_created_idx
  on public.attendance_requests (status, created_at desc);

-- ---------------------------------------------------------------------------
-- Izin/sakit inbox: pending first, then most recent submissions.
-- ---------------------------------------------------------------------------

create or replace function public.rpc_list_attendance_requests(
  p_status text default 'all',
  p_request_type text default 'all',
  p_search text default null,
  p_limit integer default 50,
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
  v_status text := lower(coalesce(nullif(trim(p_status), ''), 'all'));
  v_type text := lower(coalesce(nullif(trim(p_request_type), ''), 'all'));
  v_search text := nullif(trim(coalesce(p_search, '')), '');
  v_limit integer := coalesce(p_limit, 50);
  v_offset integer := coalesce(p_offset, 0);
  v_rows jsonb := '[]'::jsonb;
  v_total bigint := 0;
begin
  if v_uid is null then
    return presisi7_private.response(false, 'UNAUTHENTICATED', 'Sesi tidak valid.', '{}'::jsonb, v_correlation_id);
  end if;

  v_role := public.get_my_role();
  if v_role is null or v_role not in ('admin', 'petugas_tu', 'wali_kelas', 'siswa') then
    return presisi7_private.response(false, 'FORBIDDEN', 'Anda tidak berwenang melihat pengajuan izin/sakit.', '{}'::jsonb, v_correlation_id);
  end if;

  if v_status not in ('all', 'pending', 'approved', 'rejected') then
    return presisi7_private.response(false, 'VALIDATION_ERROR', 'Status pengajuan tidak valid.', '{}'::jsonb, v_correlation_id);
  end if;

  if v_type not in ('all', 'izin', 'sakit') then
    return presisi7_private.response(false, 'VALIDATION_ERROR', 'Jenis pengajuan tidak valid.', '{}'::jsonb, v_correlation_id);
  end if;

  if v_limit < 1 or v_limit > 200 or v_offset < 0 then
    return presisi7_private.response(false, 'VALIDATION_ERROR', 'Limit 1-200 dan offset tidak boleh negatif.', '{}'::jsonb, v_correlation_id);
  end if;

  select count(*)
    into v_total
  from public.attendance_requests r
  join public.students s on s.id = r.student_id
  where (v_status = 'all' or r.status::text = v_status)
    and (v_type = 'all' or r.request_type::text = v_type)
    and (
      v_search is null
      or s.full_name ilike '%' || v_search || '%'
      or s.nis ilike '%' || v_search || '%'
    )
    and (
      v_role in ('admin', 'petugas_tu')
      or (v_role = 'wali_kelas' and public.is_homeroom_student(r.student_id))
      or (v_role = 'siswa' and public.is_own_student(r.student_id))
    );

  select coalesce(jsonb_agg(to_jsonb(t) order by t.pending_rank desc, t.created_at desc), '[]'::jsonb)
    into v_rows
  from (
    select
      r.id as request_id,
      r.student_id,
      s.full_name as student_name,
      presisi7_private.mask_nis(s.nis, v_role) as nis,
      coalesce(c.name, '-') as class_name,
      r.request_type,
      r.start_date,
      r.end_date,
      r.reason,
      r.status,
      r.review_notes,
      to_char(r.created_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') as created_at,
      to_char(r.reviewed_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') as reviewed_at,
      coalesce(submitter.full_name, '-') as submitted_by_name,
      coalesce(reviewer.full_name, '-') as reviewed_by_name,
      case when v_role in ('admin', 'petugas_tu') then r.attachment_path else null end as attachment_path,
      (r.attachment_path is not null) as has_attachment,
      case when r.status = 'pending' then 1 else 0 end as pending_rank
    from public.attendance_requests r
    join public.students s on s.id = r.student_id
    left join lateral presisi7_private.resolve_effective_enrollment(r.student_id, current_date) en on true
    left join public.classes c on c.id = en.class_id
    left join public.profiles submitter on submitter.id = r.submitted_by
    left join public.profiles reviewer on reviewer.id = r.reviewed_by
    where (v_status = 'all' or r.status::text = v_status)
      and (v_type = 'all' or r.request_type::text = v_type)
      and (
        v_search is null
        or s.full_name ilike '%' || v_search || '%'
        or s.nis ilike '%' || v_search || '%'
      )
      and (
        v_role in ('admin', 'petugas_tu')
        or (v_role = 'wali_kelas' and public.is_homeroom_student(r.student_id))
        or (v_role = 'siswa' and public.is_own_student(r.student_id))
      )
    order by pending_rank desc, created_at desc
    limit v_limit
    offset v_offset
  ) t;

  return presisi7_private.response(
    true,
    'ATTENDANCE_REQUESTS_LISTED',
    'Daftar pengajuan izin/sakit berhasil diambil.',
    jsonb_build_object(
      'requests', v_rows,
      'total', v_total,
      'limit', v_limit,
      'offset', v_offset,
      'status', v_status,
      'request_type', v_type
    ),
    v_correlation_id
  );
end;
$$;

revoke all on function public.rpc_list_attendance_requests(text, text, text, integer, integer) from public, anon;
grant execute on function public.rpc_list_attendance_requests(text, text, text, integer, integer) to authenticated;

-- ---------------------------------------------------------------------------
-- Per-student attendance recap for a date range.
-- ---------------------------------------------------------------------------

create or replace function public.rpc_attendance_student_recap(
  p_start_date date,
  p_end_date date,
  p_class_id uuid default null,
  p_search text default null,
  p_limit integer default 50,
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
  v_limit integer := coalesce(p_limit, 50);
  v_offset integer := coalesce(p_offset, 0);
  v_formula text := 'hadir_plus_terlambat';
  v_rows jsonb := '[]'::jsonb;
  v_total bigint := 0;
begin
  if v_uid is null then
    return presisi7_private.response(false, 'UNAUTHENTICATED', 'Sesi tidak valid.', '{}'::jsonb, v_correlation_id);
  end if;

  v_role := public.get_my_role();
  if v_role is null or v_role not in ('admin', 'petugas_tu', 'kepala_sekolah', 'wali_kelas', 'siswa') then
    return presisi7_private.response(false, 'FORBIDDEN', 'Anda tidak berwenang melihat rekap kehadiran.', '{}'::jsonb, v_correlation_id);
  end if;

  if p_start_date is null or p_end_date is null or p_end_date < p_start_date then
    return presisi7_private.response(false, 'VALIDATION_ERROR', 'Rentang tanggal tidak valid.', '{}'::jsonb, v_correlation_id);
  end if;

  if p_end_date - p_start_date > 366 then
    return presisi7_private.response(false, 'VALIDATION_ERROR', 'Rentang maksimal 366 hari.', '{}'::jsonb, v_correlation_id);
  end if;

  if v_limit < 1 or v_limit > 200 or v_offset < 0 then
    return presisi7_private.response(false, 'VALIDATION_ERROR', 'Limit 1-200 dan offset tidak boleh negatif.', '{}'::jsonb, v_correlation_id);
  end if;

  if v_role = 'wali_kelas' and p_class_id is not null
     and not public.is_homeroom_teacher_for_class(p_class_id) then
    return presisi7_private.response(false, 'FORBIDDEN', 'Kelas bukan kelas binaan Anda.', '{}'::jsonb, v_correlation_id);
  end if;

  select ss.attendance_formula into v_formula
  from public.school_settings ss
  where ss.id = 1;

  select count(distinct a.student_id)
    into v_total
  from public.attendance a
  join public.students s on s.id = a.student_id
  where a.attendance_date between p_start_date and p_end_date
    and (p_class_id is null or a.class_id = p_class_id)
    and (
      v_search is null
      or s.full_name ilike '%' || v_search || '%'
      or s.nis ilike '%' || v_search || '%'
    )
    and (
      v_role in ('admin', 'petugas_tu', 'kepala_sekolah')
      or (v_role = 'wali_kelas' and public.is_homeroom_teacher_for_class(a.class_id))
      or (v_role = 'siswa' and public.is_own_student(a.student_id))
    );

  select coalesce(jsonb_agg(to_jsonb(t) order by t.student_name), '[]'::jsonb)
    into v_rows
  from (
    select
      s.id as student_id,
      s.full_name as student_name,
      presisi7_private.mask_nis(s.nis, v_role) as nis,
      (array_agg(c.name order by a.attendance_date desc))[1] as class_name,
      (count(*) filter (where a.status = 'hadir'))::integer as hadir,
      (count(*) filter (where a.status = 'terlambat'))::integer as terlambat,
      (count(*) filter (where a.status = 'izin'))::integer as izin,
      (count(*) filter (where a.status = 'sakit'))::integer as sakit,
      (count(*) filter (where a.status = 'alpa'))::integer as alpa,
      (count(*) filter (where a.status = 'bolos'))::integer as bolos,
      count(*)::integer as total,
      round(
        100.0 * (
          count(*) filter (where a.status = 'hadir')
          + case when v_formula = 'hadir_plus_terlambat'
              then count(*) filter (where a.status = 'terlambat')
              else 0
            end
        )::numeric / nullif(count(*), 0),
        1
      ) as attendance_rate
    from public.attendance a
    join public.students s on s.id = a.student_id
    left join public.classes c on c.id = a.class_id
    where a.attendance_date between p_start_date and p_end_date
      and (p_class_id is null or a.class_id = p_class_id)
      and (
        v_search is null
        or s.full_name ilike '%' || v_search || '%'
        or s.nis ilike '%' || v_search || '%'
      )
      and (
        v_role in ('admin', 'petugas_tu', 'kepala_sekolah')
        or (v_role = 'wali_kelas' and public.is_homeroom_teacher_for_class(a.class_id))
        or (v_role = 'siswa' and public.is_own_student(a.student_id))
      )
    group by s.id, s.full_name, s.nis
    order by s.full_name
    limit v_limit
    offset v_offset
  ) t;

  return presisi7_private.response(
    true,
    'ATTENDANCE_STUDENT_RECAP',
    'Rekap kehadiran per siswa berhasil diambil.',
    jsonb_build_object(
      'start_date', p_start_date,
      'end_date', p_end_date,
      'class_id', p_class_id,
      'rows', v_rows,
      'total', v_total,
      'limit', v_limit,
      'offset', v_offset
    ),
    v_correlation_id
  );
end;
$$;

revoke all on function public.rpc_attendance_student_recap(date, date, uuid, text, integer, integer) from public, anon;
grant execute on function public.rpc_attendance_student_recap(date, date, uuid, text, integer, integer) to authenticated;
