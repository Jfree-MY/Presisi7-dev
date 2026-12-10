-- Presisi7 | Migration 0036
-- Student self-service leave requests are limited to the current Jakarta date.
-- Staff (admin/TU/wali kelas) keep the existing retroactive date range rules.

create or replace function public.rpc_submit_attendance_request(
  p_student_id uuid,
  p_request_type text,
  p_start_date date,
  p_end_date date,
  p_reason text,
  p_attachment_path text default null,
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
  v_today date := (now() at time zone 'Asia/Jakarta')::date;
  v_request_type public.request_type;
  v_student public.students%rowtype;
  v_settings public.school_settings%rowtype;
  v_request public.attendance_requests%rowtype;
  v_fingerprint text;
  v_idem jsonb;
  v_response jsonb;
begin
  if v_uid is null then
    return presisi7_private.response(false, 'UNAUTHENTICATED', 'Sesi tidak valid.', '{}'::jsonb, v_correlation_id);
  end if;

  v_role := public.get_my_role();
  if v_role is null then
    return presisi7_private.response(false, 'FORBIDDEN', 'Profil tidak aktif.', '{}'::jsonb, v_correlation_id);
  end if;

  if p_request_type is null or p_request_type not in ('izin','sakit') then
    return presisi7_private.response(false, 'VALIDATION_ERROR', 'Jenis pengajuan tidak valid.', '{}'::jsonb, v_correlation_id);
  end if;
  v_request_type := p_request_type::public.request_type;

  if p_student_id is null or p_start_date is null or p_end_date is null then
    return presisi7_private.response(false, 'VALIDATION_ERROR', 'Siswa dan rentang tanggal wajib diisi.', '{}'::jsonb, v_correlation_id);
  end if;

  if p_end_date < p_start_date then
    return presisi7_private.response(false, 'VALIDATION_ERROR', 'Tanggal akhir tidak boleh sebelum tanggal mulai.', '{}'::jsonb, v_correlation_id);
  end if;

  if p_reason is null or char_length(trim(p_reason)) < 5 then
    return presisi7_private.response(false, 'VALIDATION_ERROR', 'Alasan minimal 5 karakter.', '{}'::jsonb, v_correlation_id);
  end if;

  if p_attachment_path is not null then
    if char_length(p_attachment_path) > 512
       or p_attachment_path ~* '^https?://'
       or p_attachment_path like '%..%'
       or left(p_attachment_path, 1) = '/' then
      return presisi7_private.response(false, 'VALIDATION_ERROR', 'Lokasi lampiran tidak valid.', '{}'::jsonb, v_correlation_id);
    end if;
  end if;

  select s.* into v_student from public.students s where s.id = p_student_id;

  if not found or v_student.is_active = false then
    return presisi7_private.response(false, 'NOT_FOUND', 'Siswa tidak ditemukan atau tidak aktif.', '{}'::jsonb, v_correlation_id);
  end if;

  if v_role = 'siswa' then
    if not public.is_own_student(v_student.id) then
      return presisi7_private.response(false, 'FORBIDDEN', 'Anda hanya dapat mengajukan untuk diri sendiri.', '{}'::jsonb, v_correlation_id);
    end if;

    select ss.* into v_settings from public.school_settings ss where ss.id = 1;
    if v_settings.id is null or v_settings.allow_student_leave_request = false then
      return presisi7_private.response(false, 'FORBIDDEN', 'Fitur pengajuan mandiri siswa tidak diaktifkan.', '{}'::jsonb, v_correlation_id);
    end if;

    if p_start_date <> v_today or p_end_date <> v_today then
      return presisi7_private.response(
        false,
        'VALIDATION_ERROR',
        'Pengajuan siswa hanya dapat dibuat untuk tanggal hari ini (' || to_char(v_today, 'DD-MM-YYYY') || ').',
        '{}'::jsonb,
        v_correlation_id
      );
    end if;
  elsif v_role = 'wali_kelas' then
    if not public.is_homeroom_student(v_student.id) then
      return presisi7_private.response(false, 'FORBIDDEN', 'Siswa bukan anggota kelas binaan Anda.', '{}'::jsonb, v_correlation_id);
    end if;
  elsif v_role not in ('admin', 'petugas_tu') then
    return presisi7_private.response(false, 'FORBIDDEN', 'Anda tidak berwenang mengajukan izin/sakit.', '{}'::jsonb, v_correlation_id);
  end if;

  v_fingerprint := presisi7_private.fingerprint(
    array[
      'submit_attendance_request',
      p_student_id::text,
      v_request_type::text,
      p_start_date::text,
      p_end_date::text,
      trim(p_reason),
      p_attachment_path
    ]
  );

  v_idem := presisi7_private.check_idempotent(p_idempotency_key, 'submit_attendance_request', v_fingerprint);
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

  if exists (
    select 1
    from public.attendance_requests r
    where r.student_id = p_student_id
      and r.status in ('pending','approved')
      and daterange(r.start_date, r.end_date, '[]')
          && daterange(p_start_date, p_end_date, '[]')
  ) then
    return presisi7_private.response(false, 'CONFLICT', 'Rentang tanggal bertumpang tindih dengan pengajuan lain.', '{}'::jsonb, v_correlation_id);
  end if;

  v_idem := presisi7_private.claim_idempotent(p_idempotency_key, 'submit_attendance_request', v_fingerprint);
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

  begin
    insert into public.attendance_requests (
      student_id,
      request_type,
      start_date,
      end_date,
      reason,
      attachment_path,
      status,
      submitted_by
    )
    values (
      v_student.id,
      v_request_type,
      p_start_date,
      p_end_date,
      trim(p_reason),
      p_attachment_path,
      'pending',
      v_uid
    )
    returning * into v_request;
  exception
    when exclusion_violation then
      delete from presisi7_private.idempotency_keys where key = p_idempotency_key;
      return presisi7_private.response(false, 'CONFLICT', 'Rentang tanggal bertumpang tindih dengan pengajuan lain.', '{}'::jsonb, v_correlation_id);
  end;

  perform presisi7_private.write_audit(
    v_uid,
    'attendance_request.submit',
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
      'has_attachment', v_request.attachment_path is not null
    ),
    null,
    v_correlation_id
  );

  v_response := presisi7_private.response(
    true,
    'REQUEST_SUBMITTED',
    'Pengajuan berhasil dibuat dan menunggu review.',
    jsonb_build_object(
      'request_id', v_request.id,
      'student_id', v_request.student_id,
      'request_type', v_request.request_type,
      'start_date', v_request.start_date,
      'end_date', v_request.end_date,
      'status', v_request.status,
      'replayed', false
    ),
    v_correlation_id
  );

  perform presisi7_private.finish_idempotent(p_idempotency_key, v_response);

  return v_response;
end;
$$;

revoke all on function public.rpc_submit_attendance_request(uuid, text, date, date, text, text, uuid) from public, anon;
grant execute on function public.rpc_submit_attendance_request(uuid, text, date, date, text, text, uuid) to authenticated;
