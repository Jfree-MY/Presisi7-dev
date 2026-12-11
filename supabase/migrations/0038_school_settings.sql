-- Presisi7 | Migration 0038
-- Admin-managed school settings. The table has no direct UPDATE grant, so the
-- audited RPC is the only write path.

create or replace function public.rpc_update_school_settings(
  p_school_name text,
  p_school_level text,
  p_default_alpa_cutoff_time time,
  p_require_checkout_scan boolean,
  p_allow_student_leave_request boolean,
  p_attendance_formula text,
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

  if v_level not in ('SD', 'SMP', 'SMA', 'SMK', 'MI', 'MTS', 'MA') then
    return presisi7_private.response(false, 'VALIDATION_ERROR', 'Jenjang sekolah tidak valid.', '{}'::jsonb, v_correlation_id);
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

  select * into v_old from public.school_settings where id = 1 for update;
  if not found then
    return presisi7_private.response(false, 'NOT_FOUND', 'Pengaturan sekolah belum tersedia.', '{}'::jsonb, v_correlation_id);
  end if;

  v_fingerprint := presisi7_private.fingerprint(
    array[
      'update_school_settings',
      v_name,
      v_level,
      p_default_alpa_cutoff_time::text,
      p_require_checkout_scan::text,
      p_allow_student_leave_request::text,
      v_formula
    ]
  );

  v_idem := presisi7_private.check_idempotent(p_idempotency_key, 'update_school_settings', v_fingerprint);
  if v_idem is not null then
    if v_idem->>'status' = 'conflict' then
      return presisi7_private.response(false, 'IDEMPOTENCY_CONFLICT', 'Idempotency key sudah dipakai untuk permintaan berbeda.', '{}'::jsonb, v_correlation_id);
    end if;
    if v_idem->'response' is null then
      return presisi7_private.response(false, 'CONFLICT', 'Permintaan dengan idempotency key ini masih diproses.', '{}'::jsonb, v_correlation_id);
    end if;
    return jsonb_set(v_idem->'response', '{data}', coalesce(v_idem->'response'->'data', '{}'::jsonb) || jsonb_build_object('replayed', true), true);
  end if;

  v_idem := presisi7_private.claim_idempotent(p_idempotency_key, 'update_school_settings', v_fingerprint);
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
      default_alpa_cutoff_time = p_default_alpa_cutoff_time,
      require_checkout_scan = p_require_checkout_scan,
      allow_student_leave_request = p_allow_student_leave_request,
      attendance_formula = v_formula,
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
      'default_alpa_cutoff_time', v_old.default_alpa_cutoff_time,
      'require_checkout_scan', v_old.require_checkout_scan,
      'allow_student_leave_request', v_old.allow_student_leave_request,
      'attendance_formula', v_old.attendance_formula,
      'policy_version', v_old.policy_version
    ),
    jsonb_build_object(
      'id', v_new.id,
      'school_name', v_new.school_name,
      'school_level', v_new.school_level,
      'default_alpa_cutoff_time', v_new.default_alpa_cutoff_time,
      'require_checkout_scan', v_new.require_checkout_scan,
      'allow_student_leave_request', v_new.allow_student_leave_request,
      'attendance_formula', v_new.attendance_formula,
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
      'default_alpa_cutoff_time', v_new.default_alpa_cutoff_time,
      'require_checkout_scan', v_new.require_checkout_scan,
      'allow_student_leave_request', v_new.allow_student_leave_request,
      'attendance_formula', v_new.attendance_formula,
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

revoke all on function public.rpc_update_school_settings(text, text, time, boolean, boolean, text, uuid) from public, anon;
grant execute on function public.rpc_update_school_settings(text, text, time, boolean, boolean, text, uuid) to authenticated;
