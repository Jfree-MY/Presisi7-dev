-- Presisi7 | Force password change smoke test
-- Run against a development database only. Everything is rolled back.
--   supabase db query --linked --file supabase/tests/database/password_change_smoke.sql

begin;

insert into auth.users (
  id, instance_id, aud, role, email, encrypted_password,
  email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at
)
values (
  '8a8a8a8a-1111-4111-8111-111111111111',
  '00000000-0000-0000-0000-000000000000',
  'authenticated', 'authenticated', 'flag.password@presisi7.invalid', '',
  now(), '{"provider":"email","providers":["email"]}'::jsonb, '{}'::jsonb, now(), now()
);

insert into public.profiles (id, full_name, role, is_active, must_change_password)
values (
  '8a8a8a8a-1111-4111-8111-111111111111',
  'Uji Ganti Password',
  'siswa',
  true,
  true
);

set local role authenticated;

do $$
declare
  v_user uuid := '8a8a8a8a-1111-4111-8111-111111111111';
  v_flag boolean;
  v_res jsonb;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', v_user, 'role', 'authenticated')::text, true);

  select must_change_password into v_flag
  from public.profiles
  where id = v_user;
  if v_flag is not true then
    raise exception 'Profile must start with must_change_password = true';
  end if;

  begin
    update public.profiles set must_change_password = false where id = v_user;
    raise exception 'Direct update of must_change_password must be denied';
  exception when insufficient_privilege then
    null;
  end;

  v_res := public.rpc_mark_password_changed();
  if v_res->>'code' <> 'PASSWORD_MARKED' then
    raise exception 'Mark password changed failed: %', v_res;
  end if;

  select must_change_password into v_flag
  from public.profiles
  where id = v_user;
  if v_flag is not false then
    raise exception 'RPC must clear must_change_password';
  end if;

  v_res := public.rpc_mark_password_changed();
  if v_res->>'code' <> 'PASSWORD_MARKED' then
    raise exception 'Mark password changed must be idempotent: %', v_res;
  end if;
end;
$$;

reset role;

do $$
begin
  if has_function_privilege('anon', 'public.rpc_mark_password_changed()', 'EXECUTE') then
    raise exception 'anon must not execute rpc_mark_password_changed';
  end if;
end;
$$;

rollback;
