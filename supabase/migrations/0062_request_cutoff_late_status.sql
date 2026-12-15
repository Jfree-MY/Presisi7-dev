-- Presisi7 | Migration 0062
-- Batas pengajuan izin setengah hari dan status terlambat.
--
-- * Pengajuan datang terlambat hanya dapat dikirim sampai batas jam yang
--   diatur admin (default 09:00) pada tanggal yang diajukan.
-- * Pengajuan pulang lebih awal harus dikirim minimal N menit sebelum jam
--   pulang (default 30 menit) dan tidak dapat dibuat untuk tanggal lampau.
-- * Siswa dengan izin datang terlambat tetap tercatat "terlambat" di laporan,
--   baik saat disetujui maupun setelah scan. Persetujuan tidak lagi mengubah
--   status menjadi izin atau hadir.

alter table public.school_settings
  add column if not exists late_arrival_request_cutoff time not null default '09:00',
  add column if not exists early_leave_lead_minutes integer not null default 30;

alter table public.school_settings
  drop constraint if exists school_settings_early_leave_lead_check;

alter table public.school_settings
  add constraint school_settings_early_leave_lead_check
  check (early_leave_lead_minutes between 0 and 240);

drop function if exists public.rpc_save_school_settings(text, text, text, text, text, time, boolean, boolean, text, uuid);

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
  p_early_leave_lead_minutes integer default 30,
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

  if p_early_leave_lead_minutes is null
     or p_early_leave_lead_minutes < 0
     or p_early_leave_lead_minutes > 240 then
    return presisi7_private.response(false, 'VALIDATION_ERROR', 'Batas pengajuan pulang lebih awal harus 0-240 menit.', '{}'::jsonb, v_correlation_id);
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
      p_late_arrival_request_cutoff::text,
      p_early_leave_lead_minutes::text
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
      early_leave_lead_minutes = p_early_leave_lead_minutes,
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
      'early_leave_lead_minutes', v_old.early_leave_lead_minutes,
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
      'early_leave_lead_minutes', v_new.early_leave_lead_minutes,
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
      'early_leave_lead_minutes', v_new.early_leave_lead_minutes,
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

revoke all on function public.rpc_save_school_settings(text, text, text, text, text, time, boolean, boolean, text, time, integer, uuid) from public, anon;
grant execute on function public.rpc_save_school_settings(text, text, text, text, text, time, boolean, boolean, text, time, integer, uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- Pengajuan: batas waktu setengah hari.
-- ---------------------------------------------------------------------------
drop function if exists public.rpc_submit_attendance_request(uuid, text, date, date, text, text, uuid, text, time);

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

      if p_start_date = v_today
         and (now() at time zone 'Asia/Jakarta')::time
             > (v_schedule.check_out_start - make_interval(mins => v_settings.early_leave_lead_minutes)) then
        return presisi7_private.response(
          false,
          'VALIDATION_ERROR',
          'Pengajuan pulang lebih awal harus dikirim minimal '
            || v_settings.early_leave_lead_minutes
            || ' menit sebelum jam pulang ('
            || to_char(v_schedule.check_out_start, 'HH24:MI')
            || ').',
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

-- ---------------------------------------------------------------------------
-- Persetujuan: datang terlambat selalu tercatat terlambat.
-- ---------------------------------------------------------------------------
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
  v_pending jsonb := '[]'::jsonb;
  v_new_status public.attendance_status;
  v_fingerprint text;
  v_idem jsonb;
  v_response jsonb;
begin
  if v_uid is null then
    return presisi7_private.response(false, 'UNAUTHENTICATED', 'Sesi tidak valid.', '{}'::jsonb, v_correlation_id);
  end if;

  v_role := public.get_my_role();
  if v_role is null or v_role not in ('admin', 'petugas_tu', 'wali_kelas') then
    return presisi7_private.response(false, 'FORBIDDEN', 'Anda tidak berwenang mereview pengajuan.', '{}'::jsonb, v_correlation_id);
  end if;

  if p_decision is null or p_decision not in ('approved','rejected') then
    return presisi7_private.response(false, 'VALIDATION_ERROR', 'Keputusan review tidak valid.', '{}'::jsonb, v_correlation_id);
  end if;
  v_decision := p_decision::public.request_status;

  if v_role = 'wali_kelas' and v_decision <> 'rejected' then
    return presisi7_private.response(false, 'FORBIDDEN', 'Wali kelas hanya dapat menolak atau memverifikasi pengajuan.', '{}'::jsonb, v_correlation_id);
  end if;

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

  if v_role = 'wali_kelas' and not public.is_homeroom_student(v_request.student_id) then
    return presisi7_private.response(false, 'FORBIDDEN', 'Siswa bukan anggota kelas binaan Anda.', '{}'::jsonb, v_correlation_id);
  end if;

  if v_decision = 'approved' and v_request.verified_at is null then
    return presisi7_private.response(
      false,
      'NOT_VERIFIED',
      'Pengajuan belum diverifikasi wali kelas. Verifikasi terlebih dahulu sebelum disetujui.',
      '{}'::jsonb,
      v_correlation_id
    );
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

  if v_decision = 'approved' and v_request.day_part = 'full_day' then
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
  elsif v_decision = 'approved' then
    v_date := v_request.start_date;

    select cal.day_type into v_day_type
    from public.school_calendar cal
    where cal.calendar_date = v_date;

    if v_day_type in ('holiday', 'no_school') then
      v_skipped := v_skipped || jsonb_build_array(
        jsonb_build_object('date', v_date, 'reason', 'Hari libur')
      );
    else
      select e.class_id, e.academic_year_id
        into v_enrollment
      from presisi7_private.resolve_effective_enrollment(v_request.student_id, v_date) e;

      if not found then
        v_skipped := v_skipped || jsonb_build_array(
          jsonb_build_object('date', v_date, 'reason', 'Tidak ada enrollment efektif')
        );
      else
        perform pg_catalog.pg_advisory_xact_lock(
          pg_catalog.hashtextextended(v_request.student_id::text || ':' || v_date::text, 0)
        );

        select a.* into v_existing
        from public.attendance a
        where a.student_id = v_request.student_id
          and a.attendance_date = v_date;

        if v_request.day_part = 'late_arrival' then
          if v_existing.id is not null
             and (
               v_existing.status in ('sakit', 'bolos')
               or (
                 v_existing.status in ('hadir', 'terlambat')
                 and v_existing.check_in_at is not null
               )
             ) then
            v_skipped := v_skipped || jsonb_build_array(
              jsonb_build_object('date', v_date, 'reason', 'Kehadiran sudah tercatat')
            );
          else
            if v_existing.id is null then
              insert into public.attendance (
                student_id,
                class_id,
                academic_year_id,
                attendance_date,
                status,
                notes,
                attendance_request_id
              )
              values (
                v_request.student_id,
                v_enrollment.class_id,
                v_enrollment.academic_year_id,
                v_date,
                'terlambat',
                'Izin datang terlambat sampai pukul ' || to_char(v_request.partial_at, 'HH24:MI'),
                v_request.id
              )
              returning * into v_attendance;
            else
              update public.attendance
              set status = 'terlambat',
                  attendance_request_id = v_request.id,
                  notes = concat_ws(
                    '; ',
                    nullif(v_existing.notes, ''),
                    'Izin datang terlambat sampai pukul ' || to_char(v_request.partial_at, 'HH24:MI')
                  )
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
                'day_part', v_request.day_part,
                'partial_at', v_request.partial_at,
                'replaced_status', v_existing.status,
                'result_status', 'terlambat'
              )
            );

            v_applied := v_applied || jsonb_build_array(v_date);
          end if;
        elsif v_existing.id is not null and v_existing.status in ('hadir', 'terlambat') then
          update public.attendance
          set notes = concat_ws(
                '; ',
                nullif(v_existing.notes, ''),
                'Izin pulang lebih awal mulai pukul ' || to_char(v_request.partial_at, 'HH24:MI')
              )
          where id = v_existing.id
          returning * into v_attendance;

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
              'day_part', v_request.day_part,
              'partial_at', v_request.partial_at,
              'replaced_status', v_existing.status
            )
          );

          v_applied := v_applied || jsonb_build_array(v_date);
        else
          v_pending := v_pending || jsonb_build_array(
            jsonb_build_object('date', v_date, 'reason', 'Keterangan ditambahkan saat siswa scan')
          );
        end if;
      end if;
    end if;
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
      'day_part', v_request.day_part,
      'partial_at', v_request.partial_at,
      'start_date', v_request.start_date,
      'end_date', v_request.end_date,
      'status', v_request.status,
      'verified_by', v_request.verified_by,
      'verified_at', v_request.verified_at,
      'applied_dates', v_applied,
      'skipped_dates', v_skipped,
      'pending_dates', v_pending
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
      'day_part', v_request.day_part::text,
      'partial_at', to_char(v_request.partial_at, 'HH24:MI'),
      'applied_dates', v_applied,
      'skipped_dates', v_skipped,
      'pending_dates', v_pending,
      'applied_count', jsonb_array_length(v_applied),
      'skipped_count', jsonb_array_length(v_skipped),
      'pending_count', jsonb_array_length(v_pending),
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
-- Scan: datang terlambat tetap tercatat terlambat.
-- ---------------------------------------------------------------------------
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
  v_partial_late public.attendance_requests%rowtype;
  v_partial_early public.attendance_requests%rowtype;
  v_checkin_end time;
  v_checkout_start time;
  v_status public.attendance_status;
  v_event public.attendance_event_type;
  v_is_checkout boolean := false;
  v_is_partial_checkin boolean := false;
  v_note text;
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

  if p_raw_token is null or p_raw_token !~* '^([a-f0-9]{64}|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$' then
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

  if lower(trim(p_raw_token)) ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    select t.token_hash into v_token_hash
    from public.qr_tokens t
    where t.id = lower(trim(p_raw_token))::uuid
      and t.revoked_at is null;
  else
    v_token_hash := encode(extensions.digest(lower(trim(p_raw_token)), 'sha256'), 'hex');
  end if;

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

  select r.* into v_partial_late
  from public.attendance_requests r
  where r.student_id = v_student.id
    and r.start_date = v_local_date
    and r.end_date = v_local_date
    and r.status = 'approved'
    and r.day_part = 'late_arrival';

  select r.* into v_partial_early
  from public.attendance_requests r
  where r.student_id = v_student.id
    and r.start_date = v_local_date
    and r.end_date = v_local_date
    and r.status = 'approved'
    and r.day_part = 'early_leave';

  v_checkin_end := case
    when v_partial_late.id is not null and v_partial_late.partial_at > v_schedule.check_in_end
      then v_partial_late.partial_at
    else v_schedule.check_in_end
  end;

  v_checkout_start := case
    when v_partial_early.id is not null and v_partial_early.partial_at < v_schedule.check_out_start
      then v_partial_early.partial_at
    else v_schedule.check_out_start
  end;

  if v_attendance.id is null then
    if v_mode = 'check_out' then
      return presisi7_private.response(false, 'CHECKIN_REQUIRED', 'Belum ada check-in untuk hari ini.', '{}'::jsonb, v_correlation_id);
    end if;

    if v_local_time < v_schedule.check_in_start or v_local_time > v_checkin_end then
      return presisi7_private.response(false, 'OUTSIDE_CHECKIN_WINDOW', 'Waktu scan masuk sudah di luar jadwal.', '{}'::jsonb, v_correlation_id);
    end if;

    if v_partial_late.id is not null and v_local_time <= v_partial_late.partial_at then
      v_status := 'terlambat';
      v_note := 'Check-in dengan izin datang terlambat sampai pukul ' || to_char(v_partial_late.partial_at, 'HH24:MI');
    else
      v_status := presisi7_private.checkin_status(
        v_local_time,
        v_schedule.on_time_until,
        v_schedule.late_grace_minutes
      );
    end if;

    if v_partial_early.id is not null then
      v_note := concat_ws(
        '; ',
        v_note,
        'Izin pulang lebih awal mulai pukul ' || to_char(v_partial_early.partial_at, 'HH24:MI')
      );
    end if;

    v_event := 'check_in';
    v_is_checkout := false;
  elsif v_mode <> 'check_out'
        and v_attendance.check_in_at is null
        and v_partial_late.id is not null
        and v_attendance.status in ('alpa', 'izin', 'terlambat') then
    if v_local_time > v_checkin_end then
      return presisi7_private.response(false, 'OUTSIDE_CHECKIN_WINDOW', 'Waktu scan masuk sudah di luar jadwal yang disetujui.', '{}'::jsonb, v_correlation_id);
    end if;

    v_status := 'terlambat';
    v_event := 'check_in';
    v_is_checkout := false;
    v_is_partial_checkin := true;
    v_note := 'Check-in dengan izin datang terlambat sampai pukul ' || to_char(v_partial_late.partial_at, 'HH24:MI');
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

    if v_attendance.check_in_at is null then
      return presisi7_private.response(false, 'CHECKIN_REQUIRED', 'Belum ada check-in untuk hari ini.', '{}'::jsonb, v_correlation_id);
    end if;

    if v_attendance.check_out_at is not null then
      return presisi7_private.response(false, 'ALREADY_RECORDED', 'Check-out hari ini sudah tercatat.', '{}'::jsonb, v_correlation_id);
    end if;

    if v_local_time < v_checkout_start or v_local_time > v_schedule.check_out_end then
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
  elsif v_is_partial_checkin then
    update public.attendance
    set status = v_status,
        check_in_at = v_now,
        notes = concat_ws('; ', nullif(v_attendance.notes, ''), v_note)
    where id = v_attendance.id
    returning * into v_attendance;
  else
    insert into public.attendance (
      student_id,
      class_id,
      academic_year_id,
      attendance_date,
      status,
      check_in_at,
      notes
    )
    values (
      v_student.id,
      v_enrollment.class_id,
      v_enrollment.academic_year_id,
      v_local_date,
      v_status,
      v_now,
      v_note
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
      'schedule_id', v_schedule.id,
      'day_part', case
        when v_partial_late.id is not null then 'late_arrival'
        when v_partial_early.id is not null then 'early_leave'
        else 'full_day'
      end,
      'partial_at', coalesce(v_partial_late.partial_at, v_partial_early.partial_at)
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
      'check_out_at', v_attendance.check_out_at,
      'notes', v_attendance.notes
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
    'notes', v_attendance.notes,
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

-- ---------------------------------------------------------------------------
-- Notifikasi pengajuan: sebutkan lingkup setengah hari.
-- ---------------------------------------------------------------------------
create or replace function presisi7_private.notify_request_created()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public, presisi7_private
as $$
declare
  v_student_name text;
  v_class_name text;
  v_homeroom uuid;
  v_type_label text;
  v_range text;
  v_scope text;
  v_recipient uuid;
begin
  select s.full_name into v_student_name
  from public.students s
  where s.id = new.student_id;

  select c.name, c.homeroom_teacher_id
    into v_class_name, v_homeroom
  from presisi7_private.resolve_effective_enrollment(new.student_id, new.start_date) e
  join public.classes c on c.id = e.class_id
  limit 1;

  v_type_label := case when new.request_type = 'izin' then 'izin' else 'sakit' end;
  v_range := to_char(new.start_date, 'DD-MM-YYYY')
    || case
         when new.end_date <> new.start_date
           then ' sampai ' || to_char(new.end_date, 'DD-MM-YYYY')
         else ''
       end;

  v_scope := case
    when new.day_part = 'late_arrival' then
      ' (datang terlambat sampai pukul ' || to_char(new.partial_at, 'HH24:MI') || ')'
    when new.day_part = 'early_leave' then
      ' (pulang lebih awal mulai pukul ' || to_char(new.partial_at, 'HH24:MI') || ')'
    else ''
  end;

  for v_recipient in
    select p.id
    from public.profiles p
    where p.is_active = true
      and p.role in ('admin', 'kepala_sekolah', 'petugas_tu')
      and p.id <> new.submitted_by
    union
    select v_homeroom
    where v_homeroom is not null
      and v_homeroom <> new.submitted_by
  loop
    perform presisi7_private.notify_user(
      v_recipient,
      'request.new',
      'Pengajuan ' || v_type_label || ' baru',
      coalesce(v_student_name, 'Siswa')
        || case when v_class_name is null then '' else ' (' || v_class_name || ')' end
        || ' mengajukan ' || v_type_label || ' untuk ' || v_range || v_scope || '.',
      '/pengajuan',
      jsonb_build_object(
        'request_id', new.id,
        'student_id', new.student_id,
        'request_type', new.request_type,
        'status', new.status
      )
    );
  end loop;

  return new;
end;
$$;

revoke all on function presisi7_private.notify_request_created() from public, anon, authenticated;
