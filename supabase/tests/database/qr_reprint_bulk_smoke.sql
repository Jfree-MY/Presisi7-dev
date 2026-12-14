-- Presisi7 | QR reprint, scan by token id, and bulk revoke smoke test
-- Run against a development database only. Everything is rolled back.
--   supabase db query --linked --file supabase/tests/database/qr_reprint_bulk_smoke.sql

begin;

insert into auth.users (
  id, instance_id, aud, role, email, encrypted_password,
  email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at
)
values (
  '96000001-1111-4111-8111-111111111111',
  '00000000-0000-0000-0000-000000000000',
  'authenticated',
  'authenticated',
  'admin.qr@presisi7.invalid',
  '',
  now(),
  '{"provider":"email","providers":["email"]}'::jsonb,
  '{}'::jsonb,
  now(),
  now()
);

insert into public.profiles (id, full_name, role)
values ('96000001-1111-4111-8111-111111111111', 'Admin QR', 'admin');

insert into public.students (id, nis, full_name, gender)
values ('96000002-1111-4111-8111-111111111111', 'QR-001', 'Siswa QR Cetak', 'L');

insert into public.qr_tokens (id, student_id, token_hash, issued_by)
values
  ('96000003-1111-4111-8111-111111111111', '96000002-1111-4111-8111-111111111111', repeat('a', 64), '96000001-1111-4111-8111-111111111111');

insert into public.qr_tokens (id, student_id, token_hash, issued_by, revoked_at, revoked_by, revoke_reason)
values (
  '96000004-1111-4111-8111-111111111111',
  '96000002-1111-4111-8111-111111111111',
  repeat('b', 64),
  '96000001-1111-4111-8111-111111111111',
  now(),
  '96000001-1111-4111-8111-111111111111',
  'Uji token lama'
);

do $test$
declare
  v_res jsonb;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', '96000001-1111-4111-8111-111111111111', 'role', 'authenticated')::text, true);

  -- UUID token is recognized and continues into the existing scan flow.
  v_res := public.rpc_scan_qr_attendance(
    '96000003-1111-4111-8111-111111111111',
    null,
    'secret',
    'auto',
    gen_random_uuid()
  );
  if v_res->>'message' <> 'Perangkat tidak lengkap.' then
    raise exception 'Token id was not resolved by the scanner: %', v_res;
  end if;

  -- Unknown UUID must not leak or pass through.
  v_res := public.rpc_scan_qr_attendance(
    '00000000-0000-4000-8000-000000000000',
    null,
    'secret',
    'auto',
    gen_random_uuid()
  );
  if v_res->>'code' <> 'INVALID_QR_TOKEN' then
    raise exception 'Unknown token id must be invalid: %', v_res;
  end if;

  -- Summary counts every active student; our fixture is active.
  v_res := public.rpc_qr_summary(null, 'QR-001');
  if not coalesce((v_res->>'success')::boolean, false)
     or (v_res->'data'->>'total')::integer <> 1
     or (v_res->'data'->>'active')::integer <> 1
     or (v_res->'data'->>'missing')::integer <> 0 then
    raise exception 'QR summary failed: %', v_res;
  end if;

  -- One active token revoked, one already revoked token skipped.
  v_res := public.rpc_bulk_revoke_qr_tokens(
    array[
      '96000003-1111-4111-8111-111111111111'::uuid,
      '96000004-1111-4111-8111-111111111111'::uuid
    ],
    'Uji cabut massal kartu',
    gen_random_uuid()
  );
  if not coalesce((v_res->>'success')::boolean, false)
     or (v_res->'data'->>'revoked_count')::integer <> 1
     or (v_res->'data'->>'skipped_count')::integer <> 1 then
    raise exception 'Bulk revoke failed: %', v_res;
  end if;

  if exists (
    select 1 from public.qr_tokens
    where id = '96000003-1111-4111-8111-111111111111'
      and revoked_at is null
  ) then
    raise exception 'Bulk revoke must revoke the active token';
  end if;
end;
$test$;

rollback;
