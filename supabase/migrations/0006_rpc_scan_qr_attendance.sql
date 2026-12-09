-- Presisi7 | Fase 2 | Migration 0006
-- rpc_scan_qr_attendance: single transactional QR check-in/check-out.
-- The client never supplies student identity, status, date, or timestamps.

create or replace function public.rpc_scan_qr_attendance(
  p_raw_token text,
  p_device_id uuid,
  p_device_secret text,
  p_mode text default 'auto',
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
  v_local_date date := (clock_timestamp() at time zone 'Asia/Jakarta')::date;
  v_local_time time := (clock_timestamp() at time zone 'Asia/Jakarta')::time;
  v_mode text := lower(coalesce(nullif(trim(p_mode), ''), 'auto'));
  v_token_hash text;
  v_token public.qr_tokens%rowtype;
  v_student public.students%rowtype;
  v_device public.devices%rowtype;
  v_settings public.school_settings%rowtype;
  v_enrollment record;
  v_schedule public.schedules%rowtype;
  v_day_type public.calendar_day_type;
  v_attendance public.attendance%rowtype;
  v_status public.attendance_status;
  v_event public.attendance_event_type;
  v_is_checkout boolean := false;
  v_class_name text;
  v_fingerprint text;
  v_idem jsonb;
  v_response jsonb;
  v_data jsonb;
  v_prev_data jsonb;
begin
  if v_uid is null then
    return presisi7_private.response(false, 'UNAUTHENTICATED', 'Sesi tidak valid.', '{}'::jsonb, v_correlation_id);
  end if;

  v_role := public.get_my_role();
  if v_role is null or v_role not in ('admin', 'petugas_tu', 'petugas_piket') then
    return presisi7_private.response(false, 'FORBIDDEN', 'Anda tidak berwenang melakukan scan.', '{}'::jsonb, v_correlation_id);
  end if;

  if v_mode not in ('auto', 'check_in', 'check_out') then
    return presisi7_private.response(false, 'VALIDATION_ERROR', 'Mode scan tidak valid.', '{}'::jsonb, v_correlation_id);
  end if;

  if p_device_id is null or coalesce(trim(p_device_secret), '') = '' then
    return presisi7_private.response(false, 'VALIDATION_ERROR', 'Perangkat tidak lengkap.', '{}'::jsonb, v_correlation_id);
  end if;

  if p_raw_token is null or p_raw_token !~* '^[a-f0-9]{64}$' then
    return presisi7_private.response(false, 'INVALID_QR_TOKEN', 'Token QR tidak valid.', '{}'::jsonb, v_correlation_id);
  end if;

  if not presisi7_private.consume_rate_limit(
    'scan:' || v_uid::text || ':' || p_device_id::text,
    60,
    60
  ) then
    return presisi7_private.response(false, 'RATE_LIMITED', 'Terlalu banyak percobaan scan. Coba lagi sebentar.', '{}'::jsonb, v_correlation_id);
  end if;

  select d.* into v_device
  from public.devices d
  where d.id = p_device_id
    and d.is_active = true
    and d.revoked_at is null
    and d.device_secret_hash = encode(extensions.digest(trim(p_device_secret), 'sha256'), 'hex');

  if not found then
    return presisi7_private.response(false, 'ERR_UNAUTHORIZED_DEVICE', 'Perangkat tidak dikenali atau sudah dicabut.', '{}'::jsonb, v_correlation_id);
  end if;

  update public.devices
  set last_seen_at = v_now
  where id = v_device.id;

  v_token_hash := encode(extensions.digest(lower(trim(p_raw_token)), 'sha256'), 'hex');

  select t.* into v_token
  from public.qr_tokens t
  where t.token_hash = v_token_hash
    and t.revoked_at is null;

  if not found then
    return presisi7_private.response(false, 'INVALID_QR_TOKEN', 'Token QR tidak valid.', '{}'::jsonb, v_correlation_id);
  end if;

  select s.* into v_student
  from public.students s
  where s.id = v_token.student_id;

  if not found or v_student.is_active = false then
    return presisi7_private.response(false, 'STUDENT_INACTIVE', 'Siswa tidak aktif.', '{}'::jsonb, v_correlation_id);
  end if;

  v_fingerprint := presisi7_private.fingerprint(
    array['scan_qr_attendance', v_token_hash, p_device_id::text, v_mode]
  );

  v_idem := presisi7_private.check_idempotent(p_idempotency_key, 'scan_qr_attendance', v_fingerprint);

  if v_idem is not null then
    if v_idem->>'status' = 'conflict' then
      return presisi7_private.response(false, 'IDEMPOTENCY_CONFLICT', 'Idempotency key sudah dipakai untuk permintaan berbeda.', '{}'::jsonb, v_correlation_id);
    end if;

    if v_idem->'response' is null then
      return presisi7_private.response(false, 'CONFLICT', 'Permintaan dengan idempotency key ini masih diproses.', '{}'::jsonb, v_correlation_id);
    end if;

    v_response := v_idem->'response';
    v_prev_data := coalesce(v_response->'data', '{}'::jsonb) || jsonb_build_object('replayed', true);
    return jsonb_set(v_response, '{data}', v_prev_data, true);
  end if;

  -- Serialize all mutations for the same student and business date.
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(v_student.id::text || ':' || v_local_date::text, 0)
  );

  select e.class_id, e.academic_year_id
    into v_enrollment
  from presisi7_private.resolve_effective_enrollment(v_student.id, v_local_date) e;

  if not found then
    return presisi7_private.response(false, 'STUDENT_INACTIVE', 'Siswa tidak memiliki enrollment efektif hari ini.', '{}'::jsonb, v_correlation_id);
  end if;

  select cal.day_type into v_day_type
  from public.school_calendar cal
  where cal.calendar_date = v_local_date;

  if v_day_type in ('holiday', 'no_school') then
    return presisi7_private.response(false, 'ERR_HOLIDAY', 'Hari ini bukan hari belajar.', '{}'::jsonb, v_correlation_id);
  end if;

  v_schedule := presisi7_private.resolve_schedule(v_enrollment.class_id, v_local_date);
  if v_schedule.id is null then
    return presisi7_private.response(false, 'CONFIG_ERROR', 'Jadwal efektif belum dikonfigurasi untuk kelas ini.', '{}'::jsonb, v_correlation_id);
  end if;

  select ss.* into v_settings
  from public.school_settings ss
  where ss.id = 1;

  select a.* into v_attendance
  from public.attendance a
  where a.student_id = v_student.id
    and a.attendance_date = v_local_date;

  if v_attendance.id is null then
    if v_mode = 'check_out' then
      return presisi7_private.response(false, 'CHECKIN_REQUIRED', 'Belum ada check-in untuk hari ini.', '{}'::jsonb, v_correlation_id);
    end if;

    if v_local_time < v_schedule.check_in_start or v_local_time > v_schedule.check_in_end then
      return presisi7_private.response(false, 'OUTSIDE_CHECKIN_WINDOW', 'Waktu scan masuk sudah di luar jadwal.', '{}'::jsonb, v_correlation_id);
    end if;

    v_status := presisi7_private.checkin_status(
      v_local_time,
      v_schedule.on_time_until,
      v_schedule.late_grace_minutes
    );
    v_event := 'check_in';
    v_is_checkout := false;
  else
    if v_mode = 'check_in' then
      return presisi7_private.response(false, 'ALREADY_RECORDED', 'Kehadiran hari ini sudah tercatat.', '{}'::jsonb, v_correlation_id);
    end if;

    if v_settings.require_checkout_scan = false then
      return presisi7_private.response(false, 'ALREADY_RECORDED', 'Check-out tidak diwajibkan dan kehadiran sudah tercatat.', '{}'::jsonb, v_correlation_id);
    end if;

    if v_attendance.status not in ('hadir', 'terlambat') then
      return presisi7_private.response(false, 'ALREADY_RECORDED', 'Kehadiran hari ini sudah tercatat dengan status ' || v_attendance.status::text || '.', '{}'::jsonb, v_correlation_id);
    end if;

    if v_attendance.check_out_at is not null then
      return presisi7_private.response(false, 'ALREADY_RECORDED', 'Check-out hari ini sudah tercatat.', '{}'::jsonb, v_correlation_id);
    end if;

    if v_local_time < v_schedule.check_out_start or v_local_time > v_schedule.check_out_end then
      return presisi7_private.response(false, 'OUTSIDE_CHECKOUT_WINDOW', 'Waktu scan pulang belum atau sudah di luar jadwal.', '{}'::jsonb, v_correlation_id);
    end if;

    v_status := v_attendance.status;
    v_event := 'check_out';
    v_is_checkout := true;
  end if;

  -- Claim the key only after every validation passed. Any unexpected write
  -- error rolls the key back together with the attendance mutation.
  v_idem := presisi7_private.claim_idempotent(p_idempotency_key, 'scan_qr_attendance', v_fingerprint);

  if v_idem->>'status' = 'conflict' then
    return presisi7_private.response(false, 'IDEMPOTENCY_CONFLICT', 'Idempotency key sudah dipakai untuk permintaan berbeda.', '{}'::jsonb, v_correlation_id);
  end if;

  if v_idem->>'status' = 'replay' then
    if v_idem->'response' is null then
      return presisi7_private.response(false, 'CONFLICT', 'Permintaan dengan idempotency key ini masih diproses.', '{}'::jsonb, v_correlation_id);
    end if;
    v_response := v_idem->'response';
    v_prev_data := coalesce(v_response->'data', '{}'::jsonb) || jsonb_build_object('replayed', true);
    return jsonb_set(v_response, '{data}', v_prev_data, true);
  end if;

  if v_is_checkout then
    update public.attendance
    set check_out_at = v_now
    where id = v_attendance.id
    returning * into v_attendance;
  else
    insert into public.attendance (
      student_id,
      class_id,
      academic_year_id,
      attendance_date,
      status,
      check_in_at
    )
    values (
      v_student.id,
      v_enrollment.class_id,
      v_enrollment.academic_year_id,
      v_local_date,
      v_status,
      v_now
    )
    returning * into v_attendance;
  end if;

  insert into public.attendance_events (
    attendance_id,
    student_id,
    event_type,
    source,
    device_id,
    actor_id,
    idempotency_key,
    correlation_id,
    metadata
  )
  values (
    v_attendance.id,
    v_student.id,
    v_event,
    'qr_scan',
    v_device.id,
    v_uid,
    p_idempotency_key,
    v_correlation_id,
    jsonb_build_object(
      'mode', v_mode,
      'local_date', v_local_date,
      'local_time', v_local_time,
      'schedule_id', v_schedule.id
    )
  );

  perform presisi7_private.write_audit(
    v_uid,
    'attendance.' || v_event::text,
    'attendance',
    v_attendance.id,
    null,
    jsonb_build_object(
      'student_id', v_student.id,
      'class_id', v_attendance.class_id,
      'attendance_date', v_attendance.attendance_date,
      'status', v_attendance.status,
      'check_in_at', v_attendance.check_in_at,
      'check_out_at', v_attendance.check_out_at
    ),
    null,
    v_correlation_id
  );

  select c.name into v_class_name
  from public.classes c
  where c.id = v_attendance.class_id;

  v_data := jsonb_build_object(
    'attendance_id', v_attendance.id,
    'student_name', v_student.full_name,
    'nis', presisi7_private.mask_nis(v_student.nis, v_role),
    'class_name', v_class_name,
    'status', v_attendance.status,
    'event_type', v_event,
    'attendance_date', v_attendance.attendance_date,
    'recorded_at', to_char(v_now at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
    'check_in_at', case when v_attendance.check_in_at is null then null
      else to_char(v_attendance.check_in_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') end,
    'check_out_at', case when v_attendance.check_out_at is null then null
      else to_char(v_attendance.check_out_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') end,
    'replayed', false
  );

  v_response := presisi7_private.response(
    true,
    'ATTENDANCE_RECORDED',
    case when v_is_checkout then 'Kehadiran pulang berhasil dicatat.' else 'Kehadiran masuk berhasil dicatat.' end,
    v_data,
    v_correlation_id
  );

  perform presisi7_private.finish_idempotent(p_idempotency_key, v_response);

  return v_response;
end;
$$;

revoke all on function public.rpc_scan_qr_attendance(text, uuid, text, text, uuid) from public, anon;
grant execute on function public.rpc_scan_qr_attendance(text, uuid, text, text, uuid) to authenticated;
