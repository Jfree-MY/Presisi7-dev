-- Presisi7 | School settings RPC smoke test
-- Run against a development database only. Everything is rolled back.
--   supabase db query --linked --file supabase/tests/database/school_settings_smoke.sql

begin;

insert into auth.users (
  id, instance_id, aud, role, email, encrypted_password,
  email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at
)
values
  ('9a1a1a1a-1111-4111-8111-111111111111', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'admin.settings@presisi7.invalid', '', now(), '{"provider":"email","providers":["email"]}'::jsonb, '{}'::jsonb, now(), now()),
  ('9b2b2b2b-2222-4222-8222-222222222222', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'wali.settings@presisi7.invalid', '', now(), '{"provider":"email","providers":["email"]}'::jsonb, '{}'::jsonb, now(), now());

insert into public.profiles (id, full_name, role) values
  ('9a1a1a1a-1111-4111-8111-111111111111', 'Admin Settings Uji', 'admin'),
  ('9b2b2b2b-2222-4222-8222-222222222222', 'Wali Settings Uji', 'wali_kelas');

do $$
begin
  if has_table_privilege('authenticated', 'public.school_settings', 'UPDATE')
     or has_table_privilege('authenticated', 'public.school_settings', 'INSERT')
     or has_table_privilege('authenticated', 'public.school_settings', 'DELETE') then
    raise exception 'school_settings must not grant direct DML to authenticated';
  end if;
end;
$$;

set local role authenticated;

do $$
declare
  v_admin uuid := '9a1a1a1a-1111-4111-8111-111111111111';
  v_wali uuid := '9b2b2b2b-2222-4222-8222-222222222222';
  v_res jsonb;
  v_key uuid := gen_random_uuid();
  v_before integer;
  v_after integer;
  v_name text;
  v_level text;
  v_cutoff time;
  v_formula text;
  v_checkout boolean;
  v_request boolean;
begin
  -- Non-admin is rejected.
  perform set_config('request.jwt.claims', json_build_object('sub', v_wali, 'role', 'authenticated')::text, true);
  v_res := public.rpc_update_school_settings('Sekolah Uji', 'SMA', '08:30', true, true, 'hadir_plus_terlambat', gen_random_uuid());
  if v_res->>'code' <> 'FORBIDDEN' then
    raise exception 'Non-admin settings update must be rejected: %', v_res;
  end if;

  perform set_config('request.jwt.claims', json_build_object('sub', v_admin, 'role', 'authenticated')::text, true);

  -- Invalid values are rejected before writing.
  v_res := public.rpc_update_school_settings('X', 'SMA', '08:30', true, true, 'hadir_plus_terlambat', gen_random_uuid());
  if v_res->>'code' <> 'VALIDATION_ERROR' then
    raise exception 'Short school name must be rejected: %', v_res;
  end if;

  v_res := public.rpc_update_school_settings('Sekolah Uji', 'UNIVERSITAS', '08:30', true, true, 'hadir_plus_terlambat', gen_random_uuid());
  if v_res->>'code' <> 'VALIDATION_ERROR' then
    raise exception 'Invalid school level must be rejected: %', v_res;
  end if;

  v_res := public.rpc_update_school_settings('Sekolah Uji', 'SMA', '08:30', true, true, 'bebas', gen_random_uuid());
  if v_res->>'code' <> 'VALIDATION_ERROR' then
    raise exception 'Invalid formula must be rejected: %', v_res;
  end if;

  v_res := public.rpc_update_school_settings('Sekolah Uji', 'SMA', null, true, true, 'hadir_plus_terlambat', gen_random_uuid());
  if v_res->>'code' <> 'VALIDATION_ERROR' then
    raise exception 'Null cutoff must be rejected: %', v_res;
  end if;

  v_res := public.rpc_update_school_settings('Sekolah Uji', 'SMA', '08:30', null, true, 'hadir_plus_terlambat', gen_random_uuid());
  if v_res->>'code' <> 'VALIDATION_ERROR' then
    raise exception 'Null policy flag must be rejected: %', v_res;
  end if;

  select policy_version into v_before from public.school_settings where id = 1;

  -- Successful update bumps the policy version and stores all values.
  v_res := public.rpc_update_school_settings(
    '  Sekolah Uji Regresi  ',
    'smk',
    '09:15',
    false,
    false,
    'HADIR_ONLY',
    v_key
  );
  if not coalesce((v_res->>'success')::boolean, false) then
    raise exception 'Admin settings update failed: %', v_res;
  end if;
  if (v_res->'data'->>'policy_version')::integer <> v_before + 1 then
    raise exception 'Policy version must increment once: %', v_res;
  end if;

  select school_name, school_level, default_alpa_cutoff_time, attendance_formula,
         require_checkout_scan, allow_student_leave_request, policy_version
    into v_name, v_level, v_cutoff, v_formula, v_checkout, v_request, v_after
  from public.school_settings
  where id = 1;

  if v_name <> 'Sekolah Uji Regresi'
     or v_level <> 'SMK'
     or v_cutoff <> '09:15'::time
     or v_formula <> 'hadir_only'
     or v_checkout is not false
     or v_request is not false
     or v_after <> v_before + 1 then
    raise exception 'Stored settings do not match the request: %, %, %, %, %, %, %',
      v_name, v_level, v_cutoff, v_formula, v_checkout, v_request, v_after;
  end if;

  -- Replaying the same request returns the stored response without another version bump.
  v_res := public.rpc_update_school_settings(
    '  Sekolah Uji Regresi  ',
    'smk',
    '09:15',
    false,
    false,
    'HADIR_ONLY',
    v_key
  );
  if v_res->'data'->>'replayed' <> 'true' then
    raise exception 'Idempotent replay must be flagged: %', v_res;
  end if;
  if (select policy_version from public.school_settings where id = 1) <> v_before + 1 then
    raise exception 'Replay must not increment policy version';
  end if;

  -- Reusing the key with different values is a conflict.
  v_res := public.rpc_update_school_settings(
    'Sekolah Lain',
    'SMA',
    '09:15',
    false,
    false,
    'hadir_only',
    v_key
  );
  if v_res->>'code' <> 'IDEMPOTENCY_CONFLICT' then
    raise exception 'Changed payload with the same key must conflict: %', v_res;
  end if;
end;
$$;

reset role;

-- Audit rows are not directly readable by authenticated. Verify as owner.
do $$
declare
  v_audit integer;
begin
  select count(*) into v_audit
  from public.audit_logs
  where action = 'school_settings.update'
    and actor_id = '9a1a1a1a-1111-4111-8111-111111111111'
    and new_data->>'school_name' = 'Sekolah Uji Regresi';

  if v_audit <> 1 then
    raise exception 'Settings change must write exactly one audit row, got %', v_audit;
  end if;
end;
$$;

rollback;
