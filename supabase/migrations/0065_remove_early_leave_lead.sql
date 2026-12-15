-- Presisi7 | Migration 0065
-- Hapus batas menit pengajuan pulang lebih awal.
--
-- Pengajuan pulang lebih awal kembali fleksibel: tidak ada batas menit
-- sebelum jam pulang. Batas pengajuan datang terlambat tetap berlaku.

alter table public.school_settings
  drop constraint if exists school_settings_early_leave_lead_check;

alter table public.school_settings
  drop column if exists early_leave_lead_minutes;

drop function if exists public.rpc_save_school_settings(text, text, text, text, text, time, boolean, boolean, text, time, integer, uuid);

create or replace function public.rpc_save_school_settings(
  p_school_name text,
  p_school_level text,
  p_school_address text,
  p_logo_url text,
  p_theme_color text,
  p_default_alpa_cutoff_time time,
  p_require_checkout_scan boolean,
  p_allow_student_leave_request boolean,
  p_attendance_formula text,
  p_late_arrival_request_cutoff time default '09:00'::time,
  p_idempotency_key uuid default gen_random_uuid()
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
  v_name text := trim(coalesce(p_school_name, ''));
  v_level text := upper(trim(coalesce(p_school_level, '')));
  v_address text := nullif(trim(coalesce(p_school_address, '')), '');
  v_logo text := nullif(trim(coalesce(p_logo_url, '')), '');
  v_theme text := upper(trim(coalesce(p_theme_color, '')));
  v_formula text := lower(trim(coalesce(p_attendance_formula, '')));
  v_old public.school_settings%rowtype;
  v_new public.school_settings%rowtype;
  v_fingerprint text;
  v_idem jsonb;
  v_stored jsonb;
begin
  if v_uid is null then
    return presisi7_private.response(false, 'UNAUTHENTICATED', 'Sesi tidak valid.', '{}'::jsonb, v_correlation_id);
  end if;

  v_role := public.get_my_role();
  if v_role is distinct from 'admin' then
    return presisi7_private.response(false, 'FORBIDDEN', 'Hanya Admin yang dapat mengubah pengaturan sekolah.', '{}'::jsonb, v_correlation_id);
  end if;

  if char_length(v_name) < 2 or char_length(v_name) > 120 then
    return presisi7_private.response(false, 'VALIDATION_ERROR', 'Nama sekolah harus 2-120 karakter.', '{}'::jsonb, v_correlation_id);
  end if;

  if v_level not in ('SD', 'SMP', 'SMA', 'SMK', 'MI', 'MTS', 'MA', 'LAINNYA') then
    return presisi7_private.response(false, 'VALIDATION_ERROR', 'Jenjang sekolah tidak valid.', '{}'::jsonb, v_correlation_id);
  end if;

  if v_address is not null and char_length(v_address) > 240 then
    return presisi7_private.response(false, 'VALIDATION_ERROR', 'Alamat sekolah maksimal 240 karakter.', '{}'::jsonb, v_correlation_id);
  end if;

  if v_logo is not null and (char_length(v_logo) > 2048 or v_logo !~ '^https?://') then
    return presisi7_private.response(false, 'VALIDATION_ERROR', 'URL logo tidak valid.', '{}'::jsonb, v_correlation_id);
  end if;

  if v_theme !~ '^#[0-9A-F]{6}$' then
    return presisi7_private.response(false, 'VALIDATION_ERROR', 'Warna tema harus berupa kode hex, misalnya #0F766E.', '{}'::jsonb, v_correlation_id);
  end if;

  if p_default_alpa_cutoff_time is null then
    return presisi7_private.response(false, 'VALIDATION_ERROR', 'Jam cutoff alpa wajib diisi.', '{}'::jsonb, v_correlation_id);
  end if;

  if v_formula not in ('hadir_plus_terlambat', 'hadir_only') then
    return presisi7_private.response(false, 'VALIDATION_ERROR', 'Formula kehadiran tidak valid.', '{}'::jsonb, v_correlation_id);
  end if;

  if p_require_checkout_scan is null or p_allow_student_leave_request is null then
    return presisi7_private.response(false, 'VALIDATION_ERROR', 'Kebijakan kehadiran wajib diisi.', '{}'::jsonb, v_correlation_id);
  end if;

  if p_late_arrival_request_cutoff is null then
    return presisi7_private.response(false, 'VALIDATION_ERROR', 'Batas pengajuan datang terlambat wajib diisi.', '{}'::jsonb, v_correlation_id);
  end if;

  select * into v_old from public.school_settings where id = 1 for update;
  if not found then
    return presisi7_private.response(false, 'NOT_FOUND', 'Pengaturan sekolah belum tersedia.', '{}'::jsonb, v_correlation_id);
  end if;

  v_fingerprint := presisi7_private.fingerprint(
    array[
      'save_school_settings',
      v_name,
      v_level,
      coalesce(v_address, ''),
      coalesce(v_logo, ''),
      v_theme,
      p_default_alpa_cutoff_time::text,
      p_require_checkout_scan::text,
      p_allow_student_leave_request::text,
      v_formula,
      p_late_arrival_request_cutoff::text
    ]
  );

  v_idem := presisi7_private.check_idempotent(p_idempotency_key, 'save_school_settings', v_fingerprint);
  if v_idem is not null then
    if v_idem->>'status' = 'conflict' then
      return presisi7_private.response(false, 'IDEMPOTENCY_CONFLICT', 'Idempotency key sudah dipakai untuk permintaan berbeda.', '{}'::jsonb, v_correlation_id);
    end if;
    if v_idem->'response' is null then
      return presisi7_private.response(false, 'CONFLICT', 'Permintaan dengan idempotency key ini masih diproses.', '{}'::jsonb, v_correlation_id);
    end if;
    return jsonb_set(v_idem->'response', '{data}', coalesce(v_idem->'response'->'data', '{}'::jsonb) || jsonb_build_object('replayed', true), true);
  end if;

  v_idem := presisi7_private.claim_idempotent(p_idempotency_key, 'save_school_settings', v_fingerprint);
  if v_idem->>'status' = 'conflict' then
    return presisi7_private.response(false, 'IDEMPOTENCY_CONFLICT', 'Idempotency key sudah dipakai untuk permintaan berbeda.', '{}'::jsonb, v_correlation_id);
  end if;
  if v_idem->>'status' = 'replay' then
    if v_idem->'response' is null then
      return presisi7_private.response(false, 'CONFLICT', 'Permintaan dengan idempotency key ini masih diproses.', '{}'::jsonb, v_correlation_id);
    end if;
    return jsonb_set(v_idem->'response', '{data}', coalesce(v_idem->'response'->'data', '{}'::jsonb) || jsonb_build_object('replayed', true), true);
  end if;

  update public.school_settings
  set school_name = v_name,
      school_level = v_level,
      school_address = v_address,
      logo_url = v_logo,
      theme_color = v_theme,
      default_alpa_cutoff_time = p_default_alpa_cutoff_time,
      require_checkout_scan = p_require_checkout_scan,
      allow_student_leave_request = p_allow_student_leave_request,
      attendance_formula = v_formula,
      late_arrival_request_cutoff = p_late_arrival_request_cutoff,
      policy_version = v_old.policy_version + 1,
      updated_at = now()
  where id = 1
  returning * into v_new;

  perform presisi7_private.write_audit(
    v_uid,
    'school_settings.update',
    'school_settings',
    null,
    jsonb_build_object(
      'school_name', v_old.school_name,
      'school_level', v_old.school_level,
      'school_address', v_old.school_address,
      'logo_url', v_old.logo_url,
      'theme_color', v_old.theme_color,
      'default_alpa_cutoff_time', v_old.default_alpa_cutoff_time,
      'require_checkout_scan', v_old.require_checkout_scan,
      'allow_student_leave_request', v_old.allow_student_leave_request,
      'attendance_formula', v_old.attendance_formula,
      'late_arrival_request_cutoff', v_old.late_arrival_request_cutoff,
      'policy_version', v_old.policy_version
    ),
    jsonb_build_object(
      'id', v_new.id,
      'school_name', v_new.school_name,
      'school_level', v_new.school_level,
      'school_address', v_new.school_address,
      'logo_url', v_new.logo_url,
      'theme_color', v_new.theme_color,
      'default_alpa_cutoff_time', v_new.default_alpa_cutoff_time,
      'require_checkout_scan', v_new.require_checkout_scan,
      'allow_student_leave_request', v_new.allow_student_leave_request,
      'attendance_formula', v_new.attendance_formula,
      'late_arrival_request_cutoff', v_new.late_arrival_request_cutoff,
      'policy_version', v_new.policy_version
    ),
    null,
    v_correlation_id
  );

  v_stored := presisi7_private.response(
    true,
    'SCHOOL_SETTINGS_UPDATED',
    'Pengaturan sekolah berhasil disimpan.',
    jsonb_build_object(
      'id', v_new.id,
      'school_name', v_new.school_name,
      'school_level', v_new.school_level,
      'school_address', v_new.school_address,
      'logo_url', v_new.logo_url,
      'theme_color', v_new.theme_color,
      'default_alpa_cutoff_time', v_new.default_alpa_cutoff_time,
      'require_checkout_scan', v_new.require_checkout_scan,
      'allow_student_leave_request', v_new.allow_student_leave_request,
      'attendance_formula', v_new.attendance_formula,
      'late_arrival_request_cutoff', v_new.late_arrival_request_cutoff,
      'policy_version', v_new.policy_version,
      'updated_at', to_char(v_new.updated_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
      'replayed', false
    ),
    v_correlation_id
  );

  perform presisi7_private.finish_idempotent(p_idempotency_key, v_stored);
  return v_stored;
end;
$$;

revoke all on function public.rpc_save_school_settings(text, text, text, text, text, time, boolean, boolean, text, time, uuid) from public, anon;
grant execute on function public.rpc_save_school_settings(text, text, text, text, text, time, boolean, boolean, text, time, uuid) to authenticated;

create or replace function public.rpc_submit_attendance_request(
  p_student_id uuid,
  p_request_type text,
  p_start_date date,
  p_end_date date,
  p_reason text,
  p_attachment_path text default null,
  p_idempotency_key uuid default gen_random_uuid(),
  p_day_part text default 'full_day',
  p_partial_at time default null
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
  v_day_part public.request_day_part;
  v_partial_at time := p_partial_at;
  v_student public.students%rowtype;
  v_settings public.school_settings%rowtype;
  v_year public.academic_years%rowtype;
  v_request public.attendance_requests%rowtype;
  v_schedule public.schedules%rowtype;
  v_day_type public.calendar_day_type;
  v_class_id uuid;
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

  if p_day_part is null or lower(trim(p_day_part)) not in ('full_day','late_arrival','early_leave') then
    return presisi7_private.response(false, 'VALIDATION_ERROR', 'Lingkup waktu pengajuan tidak valid.', '{}'::jsonb, v_correlation_id);
  end if;
  v_day_part := lower(trim(p_day_part))::public.request_day_part;

  if p_student_id is null or p_start_date is null or p_end_date is null then
    return presisi7_private.response(false, 'VALIDATION_ERROR', 'Siswa dan rentang tanggal wajib diisi.', '{}'::jsonb, v_correlation_id);
  end if;

  if p_end_date < p_start_date then
    return presisi7_private.response(false, 'VALIDATION_ERROR', 'Tanggal akhir tidak boleh sebelum tanggal mulai.', '{}'::jsonb, v_correlation_id);
  end if;

  if v_request_type = 'izin' and p_end_date <> p_start_date then
    return presisi7_private.response(
      false,
      'VALIDATION_ERROR',
      'Izin hanya dapat diajukan untuk 1 hari. Gunakan jenis Sakit untuk rentang lebih dari sehari.',
      '{}'::jsonb,
      v_correlation_id
    );
  end if;

  if v_day_part = 'full_day' then
    v_partial_at := null;
  else
    if p_end_date <> p_start_date then
      return presisi7_private.response(
        false,
        'VALIDATION_ERROR',
        'Izin setengah hari hanya berlaku untuk satu tanggal.',
        '{}'::jsonb,
        v_correlation_id
      );
    end if;

    if v_partial_at is null then
      return presisi7_private.response(
        false,
        'VALIDATION_ERROR',
        case
          when v_day_part = 'late_arrival' then 'Jam datang paling lambat wajib diisi.'
          else 'Jam pulang wajib diisi.'
        end,
        '{}'::jsonb,
        v_correlation_id
      );
    end if;
  end if;

  select * into v_year from public.academic_years where is_active = true limit 1;

  if not found then
    return presisi7_private.response(false, 'VALIDATION_ERROR', 'Tahun ajaran aktif belum tersedia.', '{}'::jsonb, v_correlation_id);
  end if;

  if p_start_date < v_year.start_date or p_end_date > v_year.end_date then
    return presisi7_private.response(false, 'VALIDATION_ERROR', 'Tanggal pengajuan berada di luar tahun ajaran aktif.', '{}'::jsonb, v_correlation_id);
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

  select ss.* into v_settings from public.school_settings ss where ss.id = 1;

  if v_settings.id is null then
    return presisi7_private.response(false, 'CONFIG_ERROR', 'Pengaturan sekolah belum tersedia.', '{}'::jsonb, v_correlation_id);
  end if;

  if v_role = 'siswa' then
    if not public.is_own_student(v_student.id) then
      return presisi7_private.response(false, 'FORBIDDEN', 'Anda hanya dapat mengajukan untuk diri sendiri.', '{}'::jsonb, v_correlation_id);
    end if;

    if v_settings.allow_student_leave_request = false then
      return presisi7_private.response(false, 'FORBIDDEN', 'Fitur pengajuan mandiri siswa tidak diaktifkan.', '{}'::jsonb, v_correlation_id);
    end if;

    if v_request_type = 'izin' then
      if p_start_date < v_today or p_start_date > v_today + 7 then
        return presisi7_private.response(
          false,
          'VALIDATION_ERROR',
          'Izin siswa dapat diajukan untuk hari ini sampai 7 hari ke depan.',
          '{}'::jsonb,
          v_correlation_id
        );
      end if;
    elsif p_start_date > v_today then
      return presisi7_private.response(
        false,
        'VALIDATION_ERROR',
        'Pengajuan sakit tidak dapat dimulai pada tanggal yang akan datang.',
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

  -- Izin setengah hari harus masuk akal terhadap jadwal efektif hari itu.
  if v_day_part <> 'full_day' then
    select cal.day_type into v_day_type
    from public.school_calendar cal
    where cal.calendar_date = p_start_date;

    if v_day_type in ('holiday', 'no_school') then
      return presisi7_private.response(
        false,
        'VALIDATION_ERROR',
        'Tanggal yang dipilih bukan hari belajar.',
        '{}'::jsonb,
        v_correlation_id
      );
    end if;

    select e.class_id into v_class_id
    from presisi7_private.resolve_effective_enrollment(p_student_id, p_start_date) e;

    if v_class_id is null then
      return presisi7_private.response(
        false,
        'VALIDATION_ERROR',
        'Siswa belum memiliki kelas pada tanggal tersebut.',
        '{}'::jsonb,
        v_correlation_id
      );
    end if;

    v_schedule := presisi7_private.resolve_schedule(v_class_id, p_start_date);

    if v_schedule.id is null then
      return presisi7_private.response(
        false,
        'VALIDATION_ERROR',
        'Jadwal kelas belum diatur pada tanggal tersebut. Hubungi TU/Admin.',
        '{}'::jsonb,
        v_correlation_id
      );
    end if;

    if v_day_part = 'late_arrival' then
      if p_start_date < v_today
         or (
           p_start_date = v_today
           and (now() at time zone 'Asia/Jakarta')::time > v_settings.late_arrival_request_cutoff
         ) then
        return presisi7_private.response(
          false,
          'VALIDATION_ERROR',
          'Pengajuan datang terlambat hanya dapat dikirim sampai pukul '
            || to_char(v_settings.late_arrival_request_cutoff, 'HH24:MI')
            || ' pada tanggal tersebut.',
          '{}'::jsonb,
          v_correlation_id
        );
      end if;

      if v_partial_at <= v_schedule.check_in_end or v_partial_at > v_schedule.check_out_start then
        return presisi7_private.response(
          false,
          'VALIDATION_ERROR',
          'Jam datang harus setelah jam masuk berakhir ('
            || to_char(v_schedule.check_in_end, 'HH24:MI')
            || ') dan sebelum jam pulang dimulai ('
            || to_char(v_schedule.check_out_start, 'HH24:MI')
            || ').',
          '{}'::jsonb,
          v_correlation_id
        );
      end if;
    else
      if p_start_date < v_today then
        return presisi7_private.response(
          false,
          'VALIDATION_ERROR',
          'Pengajuan pulang lebih awal tidak dapat dibuat untuk tanggal yang sudah lewat.',
          '{}'::jsonb,
          v_correlation_id
        );
      end if;

      if v_partial_at < v_schedule.check_in_start or v_partial_at >= v_schedule.check_out_end then
        return presisi7_private.response(
          false,
          'VALIDATION_ERROR',
          'Jam pulang harus di antara jam masuk ('
            || to_char(v_schedule.check_in_start, 'HH24:MI')
            || ') dan sebelum jam pulang berakhir ('
            || to_char(v_schedule.check_out_end, 'HH24:MI')
            || ').',
          '{}'::jsonb,
          v_correlation_id
        );
      end if;
    end if;
  end if;

  v_fingerprint := presisi7_private.fingerprint(
    array[
      'submit_attendance_request',
      p_student_id::text,
      v_request_type::text,
      p_start_date::text,
      p_end_date::text,
      trim(p_reason),
      p_attachment_path,
      v_day_part::text,
      coalesce(v_partial_at::text, '')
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
      submitted_by,
      day_part,
      partial_at
    )
    values (
      v_student.id,
      v_request_type,
      p_start_date,
      p_end_date,
      trim(p_reason),
      p_attachment_path,
      'pending',
      v_uid,
      v_day_part,
      v_partial_at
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
      'day_part', v_request.day_part,
      'partial_at', v_request.partial_at,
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
      'day_part', v_request.day_part::text,
      'partial_at', to_char(v_request.partial_at, 'HH24:MI'),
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

revoke all on function public.rpc_submit_attendance_request(uuid, text, date, date, text, text, uuid, text, time) from public, anon;
grant execute on function public.rpc_submit_attendance_request(uuid, text, date, date, text, text, uuid, text, time) to authenticated;
