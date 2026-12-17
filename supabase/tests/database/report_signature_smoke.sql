-- Presisi7 | Report signature block smoke test
-- Run against a development database only. Everything is rolled back.
--   supabase db query --linked --file supabase/tests/database/report_signature_smoke.sql

begin;

insert into auth.users (
  id, instance_id, aud, role, email, encrypted_password,
  email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at
)
values (
  '9c3c3c3c-3333-4333-8333-333333333333',
  '00000000-0000-0000-0000-000000000000',
  'authenticated',
  'authenticated',
  'admin.signature@presisi7.invalid',
  '',
  now(),
  '{"provider":"email","providers":["email"]}'::jsonb,
  '{}'::jsonb,
  now(),
  now()
);

insert into public.profiles (id, full_name, role)
values ('9c3c3c3c-3333-4333-8333-333333333333', 'Admin Tanda Tangan Uji', 'admin');

set local role authenticated;

do $$
declare
  v_admin uuid := '9c3c3c3c-3333-4333-8333-333333333333';
  v_res jsonb;
  v_key uuid := gen_random_uuid();
  v_before integer;
  v_after integer;
  v_place text;
  v_tu_name text;
  v_tu_nip text;
  v_affairs_name text;
  v_affairs_nip text;
  v_principal_name text;
  v_principal_nip text;
begin
  perform set_config(
    'request.jwt.claims',
    json_build_object('sub', v_admin, 'role', 'authenticated')::text,
    true
  );

  select policy_version into v_before from public.school_settings where id = 1;

  -- Values are trimmed and stored together with the rest of the settings.
  v_res := public.rpc_save_school_settings(
    'Sekolah Tanda Tangan',
    'SMA',
    'Jalan Uji Nomor 1',
    '',
    '#1D4ED8',
    '08:30',
    true,
    true,
    'hadir_plus_terlambat',
    '09:00',
    '  Pandeglang  ',
    '  Petugas TU Uji  ',
    ' 19800101 200501 1 001  ',
    '  Wakil Kesiswaan Uji  ',
    ' 19820202 200602 2 002  ',
    '  Kepala Sekolah Uji  ',
    ' 19750303 200003 1 003  ',
    v_key
  );

  if not coalesce((v_res->>'success')::boolean, false) then
    raise exception 'Save settings with signature failed: %', v_res;
  end if;
  if (v_res->'data'->>'policy_version')::integer <> v_before + 1 then
    raise exception 'Policy version must increment once: %', v_res;
  end if;

  select report_place, tu_officer_name, tu_officer_nip,
         student_affairs_name, student_affairs_nip,
         principal_name, principal_nip, policy_version
    into v_place, v_tu_name, v_tu_nip, v_affairs_name, v_affairs_nip,
         v_principal_name, v_principal_nip, v_after
  from public.school_settings
  where id = 1;

  if v_place <> 'Pandeglang'
     or v_tu_name <> 'Petugas TU Uji'
     or v_tu_nip <> '19800101 200501 1 001'
     or v_affairs_name <> 'Wakil Kesiswaan Uji'
     or v_affairs_nip <> '19820202 200602 2 002'
     or v_principal_name <> 'Kepala Sekolah Uji'
     or v_principal_nip <> '19750303 200003 1 003'
     or v_after <> v_before + 1 then
    raise exception 'Stored signature fields do not match: %, %, %, %, %, %, %, %',
      v_place, v_tu_name, v_tu_nip, v_affairs_name, v_affairs_nip,
      v_principal_name, v_principal_nip, v_after;
  end if;

  -- Replaying the same payload is idempotent.
  v_res := public.rpc_save_school_settings(
    'Sekolah Tanda Tangan',
    'SMA',
    'Jalan Uji Nomor 1',
    '',
    '#1D4ED8',
    '08:30',
    true,
    true,
    'hadir_plus_terlambat',
    '09:00',
    'Pandeglang',
    'Petugas TU Uji',
    '19800101 200501 1 001',
    'Wakil Kesiswaan Uji',
    '19820202 200602 2 002',
    'Kepala Sekolah Uji',
    '19750303 200003 1 003',
    v_key
  );
  if v_res->'data'->>'replayed' <> 'true' then
    raise exception 'Replay must be flagged: %', v_res;
  end if;
  if (select policy_version from public.school_settings where id = 1) <> v_before + 1 then
    raise exception 'Replay must not increment policy version';
  end if;

  -- Overlong NIP is rejected.
  v_res := public.rpc_save_school_settings(
    'Sekolah Tanda Tangan',
    'SMA',
    'Jalan Uji Nomor 1',
    '',
    '#1D4ED8',
    '08:30',
    true,
    true,
    'hadir_plus_terlambat',
    '09:00',
    'Pandeglang',
    'Petugas TU Uji',
    repeat('9', 41),
    '',
    '',
    '',
    '',
    gen_random_uuid()
  );
  if v_res->>'code' <> 'VALIDATION_ERROR' then
    raise exception 'Overlong NIP must be rejected: %', v_res;
  end if;
end;
$$;

reset role;

-- Signature fields travel with the backup payload.
do $$
declare
  v_backup jsonb;
begin
  v_backup := to_jsonb((select s from public.school_settings s where s.id = 1));
  if v_backup->>'tu_officer_name' <> 'Petugas TU Uji'
     or v_backup->>'principal_nip' <> '19750303 200003 1 003' then
    raise exception 'Backup payload must include signature fields: %', v_backup;
  end if;
end;
$$;

rollback;
