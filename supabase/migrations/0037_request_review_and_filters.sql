-- Presisi7 | Migration 0037
-- 1. Approval can replace an existing "hadir" attendance when the request was
--    submitted during that school day's check-in/check-out window.
-- 2. Admin request history gains class and request-date filters.

create or replace function public.rpc_review_attendance_request(
  p_request_id uuid,
  p_decision text,
  p_review_notes text default null,
  p_idempotency_key uuid default gen_random_uuid()
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, extensions
as $$
declare
  v_uid uuid := (select auth.uid());
  v_role public.app_role;
  v_correlation_id uuid := gen_random_uuid();
  v_now timestamptz := clock_timestamp();
  v_decision public.request_status;
  v_request public.attendance_requests%rowtype;
  v_enrollment record;
  v_schedule public.schedules%rowtype;
  v_request_local date;
  v_request_time time;
  v_existing public.attendance%rowtype;
  v_attendance public.attendance%rowtype;
  v_day_type public.calendar_day_type;
  v_date date;
  v_applied jsonb := '[]'::jsonb;
  v_skipped jsonb := '[]'::jsonb;
  v_new_status public.attendance_status;
  v_fingerprint text;
  v_idem jsonb;
  v_response jsonb;
begin
  if v_uid is null then
    return presisi7_private.response(false, 'UNAUTHENTICATED', 'Sesi tidak valid.', '{}'::jsonb, v_correlation_id);
  end if;

  v_role := public.get_my_role();
  if v_role is null or v_role not in ('admin', 'petugas_tu') then
    return presisi7_private.response(false, 'FORBIDDEN', 'Hanya admin/TU yang dapat mereview pengajuan.', '{}'::jsonb, v_correlation_id);
  end if;

  if p_decision is null or p_decision not in ('approved','rejected') then
    return presisi7_private.response(false, 'VALIDATION_ERROR', 'Keputusan review tidak valid.', '{}'::jsonb, v_correlation_id);
  end if;
  v_decision := p_decision::public.request_status;

  if p_review_notes is not null and char_length(trim(p_review_notes)) < 5 and trim(p_review_notes) <> '' then
    return presisi7_private.response(false, 'VALIDATION_ERROR', 'Catatan review minimal 5 karakter atau kosong.', '{}'::jsonb, v_correlation_id);
  end if;

  v_fingerprint := presisi7_private.fingerprint(
    array[
      'review_attendance_request',
      p_request_id::text,
      v_decision::text,
      trim(coalesce(p_review_notes, ''))
    ]
  );

  v_idem := presisi7_private.check_idempotent(p_idempotency_key, 'review_attendance_request', v_fingerprint);
  if v_idem is not null then
    if v_idem->>'status' = 'conflict' then
      return presisi7_private.response(false, 'IDEMPOTENCY_CONFLICT', 'Idempotency key sudah dipakai untuk permintaan berbeda.', '{}'::jsonb, v_correlation_id);
    end if;
    if v_idem->'response' is null then
      return presisi7_private.response(false, 'CONFLICT', 'Permintaan dengan idempotency key ini masih diproses.', '{}'::jsonb, v_correlation_id);
    end if;
    v_response := v_idem->'response';
    return jsonb_set(v_response, '{data}',
      coalesce(v_response->'data', '{}'::jsonb) || jsonb_build_object('replayed', true), true);
  end if;

  select r.* into v_request
  from public.attendance_requests r
  where r.id = p_request_id
  for update;

  if not found then
    return presisi7_private.response(false, 'NOT_FOUND', 'Pengajuan tidak ditemukan.', '{}'::jsonb, v_correlation_id);
  end if;

  if v_request.status <> 'pending' then
    return presisi7_private.response(false, 'CONFLICT', 'Pengajuan sudah direview.', '{}'::jsonb, v_correlation_id);
  end if;

  v_idem := presisi7_private.claim_idempotent(p_idempotency_key, 'review_attendance_request', v_fingerprint);
  if v_idem->>'status' = 'conflict' then
    return presisi7_private.response(false, 'IDEMPOTENCY_CONFLICT', 'Idempotency key sudah dipakai untuk permintaan berbeda.', '{}'::jsonb, v_correlation_id);
  end if;
  if v_idem->>'status' = 'replay' then
    if v_idem->'response' is null then
      return presisi7_private.response(false, 'CONFLICT', 'Permintaan dengan idempotency key ini masih diproses.', '{}'::jsonb, v_correlation_id);
    end if;
    v_response := v_idem->'response';
    return jsonb_set(v_response, '{data}',
      coalesce(v_response->'data', '{}'::jsonb) || jsonb_build_object('replayed', true), true);
  end if;

  if v_decision = 'approved' then
    v_new_status := case
      when v_request.request_type = 'izin' then 'izin'::public.attendance_status
      else 'sakit'::public.attendance_status
    end;

    v_request_local := (v_request.created_at at time zone 'Asia/Jakarta')::date;
    v_request_time := (v_request.created_at at time zone 'Asia/Jakarta')::time;

    for v_date in
      select generate_series(v_request.start_date, v_request.end_date, interval '1 day')::date
    loop
      select cal.day_type into v_day_type
      from public.school_calendar cal
      where cal.calendar_date = v_date;

      if v_day_type in ('holiday', 'no_school') then
        v_skipped := v_skipped || jsonb_build_array(
          jsonb_build_object('date', v_date, 'reason', 'Hari libur')
        );
        continue;
      end if;

      select e.class_id, e.academic_year_id
        into v_enrollment
      from presisi7_private.resolve_effective_enrollment(v_request.student_id, v_date) e;

      if not found then
        v_skipped := v_skipped || jsonb_build_array(
          jsonb_build_object('date', v_date, 'reason', 'Tidak ada enrollment efektif')
        );
        continue;
      end if;

      v_schedule := presisi7_private.resolve_schedule(v_enrollment.class_id, v_date);

      perform pg_catalog.pg_advisory_xact_lock(
        pg_catalog.hashtextextended(v_request.student_id::text || ':' || v_date::text, 0)
      );

      select a.* into v_existing
      from public.attendance a
      where a.student_id = v_request.student_id
        and a.attendance_date = v_date;

      if v_existing.id is not null and v_existing.status in ('hadir','terlambat','bolos','izin','sakit') then
        if v_existing.status in ('hadir','terlambat')
           and v_schedule.id is not null
           and v_request_local = v_date
           and v_request_time >= v_schedule.check_in_start
           and v_request_time <= v_schedule.check_out_end then
          null;
        else
          v_skipped := v_skipped || jsonb_build_array(
            jsonb_build_object(
              'date', v_date,
              'reason',
              case
                when v_existing.status in ('hadir','terlambat') then 'Kehadiran sudah tercatat dan pengajuan dibuat di luar jam sekolah'
                when v_existing.status = 'bolos' then 'Kehadiran sudah tercatat'
                else 'Sudah ada izin/sakit lain'
              end
            )
          );
          continue;
        end if;
      end if;

      if v_existing.id is null then
        insert into public.attendance (
          student_id,
          class_id,
          academic_year_id,
          attendance_date,
          status,
          attendance_request_id
        )
        values (
          v_request.student_id,
          v_enrollment.class_id,
          v_enrollment.academic_year_id,
          v_date,
          v_new_status,
          v_request.id
        )
        returning * into v_attendance;
      else
        update public.attendance
        set status = v_new_status,
            check_in_at = null,
            check_out_at = null,
            attendance_request_id = v_request.id
        where id = v_existing.id
        returning * into v_attendance;
      end if;

      insert into public.attendance_events (
        attendance_id,
        student_id,
        event_type,
        source,
        actor_id,
        idempotency_key,
        correlation_id,
        metadata
      )
      values (
        v_attendance.id,
        v_request.student_id,
        'request_approved',
        'request',
        v_uid,
        gen_random_uuid(),
        v_correlation_id,
        jsonb_build_object(
          'request_id', v_request.id,
          'request_type', v_request.request_type,
          'attendance_date', v_date,
          'replaced_status', v_existing.status
        )
      );

      v_applied := v_applied || jsonb_build_array(v_date);
    end loop;
  end if;

  update public.attendance_requests
  set status = v_decision,
      reviewed_by = v_uid,
      reviewed_at = v_now,
      review_notes = nullif(trim(coalesce(p_review_notes, '')), '')
  where id = v_request.id
  returning * into v_request;

  perform presisi7_private.write_audit(
    v_uid,
    'attendance_request.review',
    'attendance_requests',
    v_request.id,
    null,
    jsonb_build_object(
      'request_id', v_request.id,
      'student_id', v_request.student_id,
      'request_type', v_request.request_type,
      'start_date', v_request.start_date,
      'end_date', v_request.end_date,
      'status', v_request.status,
      'applied_dates', v_applied,
      'skipped_dates', v_skipped
    ),
    null,
    v_correlation_id
  );

  v_response := presisi7_private.response(
    true,
    case when v_decision = 'approved' then 'REQUEST_APPROVED' else 'REQUEST_REJECTED' end,
    case when v_decision = 'approved' then 'Pengajuan disetujui.' else 'Pengajuan ditolak.' end,
    jsonb_build_object(
      'request_id', v_request.id,
      'status', v_request.status,
      'applied_dates', v_applied,
      'skipped_dates', v_skipped,
      'applied_count', jsonb_array_length(v_applied),
      'skipped_count', jsonb_array_length(v_skipped),
      'replayed', false
    ),
    v_correlation_id
  );

  perform presisi7_private.finish_idempotent(p_idempotency_key, v_response);

  return v_response;
end;
$$;

revoke all on function public.rpc_review_attendance_request(uuid, text, text, uuid) from public, anon;
grant execute on function public.rpc_review_attendance_request(uuid, text, text, uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- Admin request history filters: class and request date range.
-- ---------------------------------------------------------------------------

-- Remove the old five-argument overload so PostgREST does not return an
-- ambiguous 300 when callers omit the new optional filters.
drop function if exists public.rpc_list_attendance_requests(text, text, text, integer, integer);

create or replace function public.rpc_list_attendance_requests(
  p_status text default 'all',
  p_request_type text default 'all',
  p_search text default null,
  p_limit integer default 50,
  p_offset integer default 0,
  p_class_id uuid default null,
  p_start_date date default null,
  p_end_date date default null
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

  if (p_start_date is null) <> (p_end_date is null) then
    return presisi7_private.response(false, 'VALIDATION_ERROR', 'Rentang tanggal pengajuan harus diisi keduanya.', '{}'::jsonb, v_correlation_id);
  end if;

  if p_start_date is not null then
    if p_end_date < p_start_date then
      return presisi7_private.response(false, 'VALIDATION_ERROR', 'Rentang tanggal pengajuan tidak valid.', '{}'::jsonb, v_correlation_id);
    end if;
    if p_end_date - p_start_date > 366 then
      return presisi7_private.response(false, 'VALIDATION_ERROR', 'Rentang tanggal pengajuan maksimal 366 hari.', '{}'::jsonb, v_correlation_id);
    end if;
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
    and (p_start_date is null or r.end_date >= p_start_date)
    and (p_end_date is null or r.start_date <= p_end_date)
    and (
      p_class_id is null
      or exists (
        select 1
        from presisi7_private.resolve_effective_enrollment(r.student_id, r.start_date) en
        where en.class_id = p_class_id
      )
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
    left join lateral presisi7_private.resolve_effective_enrollment(r.student_id, r.start_date) en on true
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
      and (p_start_date is null or r.end_date >= p_start_date)
      and (p_end_date is null or r.start_date <= p_end_date)
      and (
        p_class_id is null
        or exists (
          select 1
          from presisi7_private.resolve_effective_enrollment(r.student_id, r.start_date) en2
          where en2.class_id = p_class_id
        )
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
      'request_type', v_type,
      'class_id', p_class_id,
      'start_date', p_start_date,
      'end_date', p_end_date
    ),
    v_correlation_id
  );
end;
$$;

revoke all on function public.rpc_list_attendance_requests(text, text, text, integer, integer, uuid, date, date) from public, anon;
grant execute on function public.rpc_list_attendance_requests(text, text, text, integer, integer, uuid, date, date) to authenticated;
