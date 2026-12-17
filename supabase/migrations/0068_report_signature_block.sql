-- Presisi7 | Migration 0068
-- Blok tanda tangan laporan: tempat penerbitan, nama, dan NIP pejabat sekolah.
--
-- Nilai disimpan pada school_settings agar laporan Excel/PDF yang diunduh
-- langsung memuat blok tanda tangan tanpa input ulang setiap kali ekspor.
-- Seluruh kolom boleh kosong; laporan tetap dapat diunduh dengan garis tanda
-- tangan kosong saat Admin belum mengisinya.

alter table public.school_settings
  add column if not exists report_place text,
  add column if not exists tu_officer_name text,
  add column if not exists tu_officer_nip text,
  add column if not exists student_affairs_name text,
  add column if not exists student_affairs_nip text,
  add column if not exists principal_name text,
  add column if not exists principal_nip text;

alter table public.school_settings
  drop constraint if exists school_settings_report_place_length,
  drop constraint if exists school_settings_tu_officer_name_length,
  drop constraint if exists school_settings_tu_officer_nip_length,
  drop constraint if exists school_settings_student_affairs_name_length,
  drop constraint if exists school_settings_student_affairs_nip_length,
  drop constraint if exists school_settings_principal_name_length,
  drop constraint if exists school_settings_principal_nip_length;

alter table public.school_settings
  add constraint school_settings_report_place_length
    check (report_place is null or char_length(report_place) <= 120),
  add constraint school_settings_tu_officer_name_length
    check (tu_officer_name is null or char_length(tu_officer_name) <= 120),
  add constraint school_settings_tu_officer_nip_length
    check (tu_officer_nip is null or char_length(tu_officer_nip) <= 40),
  add constraint school_settings_student_affairs_name_length
    check (student_affairs_name is null or char_length(student_affairs_name) <= 120),
  add constraint school_settings_student_affairs_nip_length
    check (student_affairs_nip is null or char_length(student_affairs_nip) <= 40),
  add constraint school_settings_principal_name_length
    check (principal_name is null or char_length(principal_name) <= 120),
  add constraint school_settings_principal_nip_length
    check (principal_nip is null or char_length(principal_nip) <= 40);

drop function if exists public.rpc_save_school_settings(text, text, text, text, text, time, boolean, boolean, text, time, uuid);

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
  p_report_place text default null,
  p_tu_officer_name text default null,
  p_tu_officer_nip text default null,
  p_student_affairs_name text default null,
  p_student_affairs_nip text default null,
  p_principal_name text default null,
  p_principal_nip text default null,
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
  v_report_place text := nullif(trim(coalesce(p_report_place, '')), '');
  v_tu_name text := nullif(trim(coalesce(p_tu_officer_name, '')), '');
  v_tu_nip text := nullif(trim(coalesce(p_tu_officer_nip, '')), '');
  v_affairs_name text := nullif(trim(coalesce(p_student_affairs_name, '')), '');
  v_affairs_nip text := nullif(trim(coalesce(p_student_affairs_nip, '')), '');
  v_principal_name text := nullif(trim(coalesce(p_principal_name, '')), '');
  v_principal_nip text := nullif(trim(coalesce(p_principal_nip, '')), '');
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

  if v_report_place is not null and char_length(v_report_place) > 120 then
    return presisi7_private.response(false, 'VALIDATION_ERROR', 'Tempat penerbitan laporan maksimal 120 karakter.', '{}'::jsonb, v_correlation_id);
  end if;

  if v_tu_name is not null and char_length(v_tu_name) > 120 then
    return presisi7_private.response(false, 'VALIDATION_ERROR', 'Nama Petugas TU maksimal 120 karakter.', '{}'::jsonb, v_correlation_id);
  end if;

  if v_tu_nip is not null and char_length(v_tu_nip) > 40 then
    return presisi7_private.response(false, 'VALIDATION_ERROR', 'NIP Petugas TU maksimal 40 karakter.', '{}'::jsonb, v_correlation_id);
  end if;

  if v_affairs_name is not null and char_length(v_affairs_name) > 120 then
    return presisi7_private.response(false, 'VALIDATION_ERROR', 'Nama Wakil Kepala Kesiswaan maksimal 120 karakter.', '{}'::jsonb, v_correlation_id);
  end if;

  if v_affairs_nip is not null and char_length(v_affairs_nip) > 40 then
    return presisi7_private.response(false, 'VALIDATION_ERROR', 'NIP Wakil Kepala Kesiswaan maksimal 40 karakter.', '{}'::jsonb, v_correlation_id);
  end if;

  if v_principal_name is not null and char_length(v_principal_name) > 120 then
    return presisi7_private.response(false, 'VALIDATION_ERROR', 'Nama Kepala Sekolah maksimal 120 karakter.', '{}'::jsonb, v_correlation_id);
  end if;

  if v_principal_nip is not null and char_length(v_principal_nip) > 40 then
    return presisi7_private.response(false, 'VALIDATION_ERROR', 'NIP Kepala Sekolah maksimal 40 karakter.', '{}'::jsonb, v_correlation_id);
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
      coalesce(v_report_place, ''),
      coalesce(v_tu_name, ''),
      coalesce(v_tu_nip, ''),
      coalesce(v_affairs_name, ''),
      coalesce(v_affairs_nip, ''),
      coalesce(v_principal_name, ''),
      coalesce(v_principal_nip, '')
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
      report_place = v_report_place,
      tu_officer_name = v_tu_name,
      tu_officer_nip = v_tu_nip,
      student_affairs_name = v_affairs_name,
      student_affairs_nip = v_affairs_nip,
      principal_name = v_principal_name,
      principal_nip = v_principal_nip,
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
      'report_place', v_old.report_place,
      'tu_officer_name', v_old.tu_officer_name,
      'tu_officer_nip', v_old.tu_officer_nip,
      'student_affairs_name', v_old.student_affairs_name,
      'student_affairs_nip', v_old.student_affairs_nip,
      'principal_name', v_old.principal_name,
      'principal_nip', v_old.principal_nip,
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
      'report_place', v_new.report_place,
      'tu_officer_name', v_new.tu_officer_name,
      'tu_officer_nip', v_new.tu_officer_nip,
      'student_affairs_name', v_new.student_affairs_name,
      'student_affairs_nip', v_new.student_affairs_nip,
      'principal_name', v_new.principal_name,
      'principal_nip', v_new.principal_nip,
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
      'report_place', v_new.report_place,
      'tu_officer_name', v_new.tu_officer_name,
      'tu_officer_nip', v_new.tu_officer_nip,
      'student_affairs_name', v_new.student_affairs_name,
      'student_affairs_nip', v_new.student_affairs_nip,
      'principal_name', v_new.principal_name,
      'principal_nip', v_new.principal_nip,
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

revoke all on function public.rpc_save_school_settings(text, text, text, text, text, time, boolean, boolean, text, time, text, text, text, text, text, text, text, uuid) from public, anon;
grant execute on function public.rpc_save_school_settings(text, text, text, text, text, time, boolean, boolean, text, time, text, text, text, text, text, text, text, uuid) to authenticated;
