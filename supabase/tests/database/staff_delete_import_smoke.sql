-- Presisi7 | Fase 2 wali, delete, and import smoke test
-- Run against a development database only. Everything is rolled back.
--   supabase db query --linked --file supabase/tests/database/staff_delete_import_smoke.sql

begin;

insert into auth.users (
  id, instance_id, aud, role, email, encrypted_password,
  email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at
)
values
  ('91000001-1111-4111-8111-111111111111', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'admin.staff@presisi7.invalid', '', now(), '{"provider":"email","providers":["email"]}'::jsonb, '{}'::jsonb, now(), now()),
  ('91000002-1111-4111-8111-111111111111', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'tu.staff@presisi7.invalid', '', now(), '{"provider":"email","providers":["email"]}'::jsonb, '{}'::jsonb, now(), now()),
  ('91000003-1111-4111-8111-111111111111', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'wali.staff@presisi7.invalid', '', now(), '{"provider":"email","providers":["email"]}'::jsonb, '{}'::jsonb, now(), now());

insert into public.profiles (id, full_name, role) values
  ('91000001-1111-4111-8111-111111111111', 'Admin Staff', 'admin'),
  ('91000002-1111-4111-8111-111111111111', 'TU Staff', 'petugas_tu'),
  ('91000003-1111-4111-8111-111111111111', 'Wali Staff', 'wali_kelas');

set local role authenticated;

do $test$
declare
  v_admin uuid := '91000001-1111-4111-8111-111111111111';
  v_tu uuid := '91000002-1111-4111-8111-111111111111';
  v_wali uuid := '91000003-1111-4111-8111-111111111111';
  v_res jsonb;
  v_year_id uuid;
  v_class_id uuid;
  v_class2_id uuid;
  v_created_id uuid;
  v_rows jsonb;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', v_admin, 'role', 'authenticated')::text, true);

  v_res := public.rpc_save_academic_year('2040/2041 Staff', '2040-07-01', '2041-06-30', true, gen_random_uuid());
  if not coalesce((v_res->>'success')::boolean, false) then
    raise exception 'Year create failed: %', v_res;
  end if;
  v_year_id := (v_res->'data'->>'id')::uuid;

  v_res := public.rpc_create_class(v_year_id, 'X Staff', 10, v_wali, gen_random_uuid());
  if not coalesce((v_res->>'success')::boolean, false) then
    raise exception 'Class create failed: %', v_res;
  end if;
  v_class_id := (v_res->'data'->>'id')::uuid;

  v_res := public.rpc_list_staff(array['wali_kelas']::public.app_role[]);
  if not exists (
    select 1
    from jsonb_array_elements(v_res->'data'->'staff') as s
    where s->>'id' = v_wali::text
      and (s->>'homeroom_class_count')::integer = 1
      and s->>'email' = 'wali.staff@presisi7.invalid'
  ) then
    raise exception 'Staff listing failed: %', v_res;
  end if;

  v_rows := jsonb_build_array(
    jsonb_build_object('nis', 'IMP-001', 'full_name', 'Siswa Impor', 'gender', 'L', 'class_name', 'X Staff'),
    jsonb_build_object('nis', '', 'full_name', 'Siswa Tanpa NIS', 'gender', 'P', 'class_name', 'X Staff')
  );

  v_res := public.rpc_import_students(v_rows, null, v_year_id, gen_random_uuid());
  if not coalesce((v_res->>'success')::boolean, false)
     or (v_res->'data'->>'created_count')::integer <> 1
     or (v_res->'data'->>'failed_count')::integer <> 1 then
    raise exception 'Student import failed: %', v_res;
  end if;
  v_created_id := (v_res->'data'->'created'->0->>'id')::uuid;

  v_res := public.rpc_class_delete_impact(v_class_id);
  if not coalesce((v_res->>'success')::boolean, false)
     or (v_res->'data'->>'students')::integer < 1 then
    raise exception 'Class delete impact failed: %', v_res;
  end if;

  v_res := public.rpc_delete_class(v_class_id, 'Uji hapus kelas berisi siswa', gen_random_uuid());
  if not coalesce((v_res->>'success')::boolean, false)
     or (v_res->'data'->'impact'->>'students')::integer < 1 then
    raise exception 'Class delete with student must cascade: %', v_res;
  end if;
  if not exists (select 1 from public.students where id = v_created_id) then
    raise exception 'Class delete must keep the student record';
  end if;

  v_res := public.rpc_delete_students(
    array[v_created_id, '99999999-9999-4999-8999-999999999999'::uuid],
    'Uji hapus siswa massal',
    gen_random_uuid()
  );
  if not coalesce((v_res->>'success')::boolean, false)
     or (v_res->'data'->>'deleted_count')::integer <> 1
     or (v_res->'data'->>'skipped_count')::integer <> 1 then
    raise exception 'Bulk delete failed: %', v_res;
  end if;

  v_res := public.rpc_create_class(v_year_id, 'XII Staff', 12, v_wali, gen_random_uuid());
  if not coalesce((v_res->>'success')::boolean, false) then
    raise exception 'Empty class create failed: %', v_res;
  end if;
  v_class_id := (v_res->'data'->>'id')::uuid;

  v_res := public.rpc_delete_class(v_class_id, 'Uji hapus kelas kosong', gen_random_uuid());
  if not coalesce((v_res->>'success')::boolean, false) then
    raise exception 'Class delete failed: %', v_res;
  end if;

  v_res := public.rpc_create_class(v_year_id, 'XI Staff', 11, v_wali, gen_random_uuid());
  if not coalesce((v_res->>'success')::boolean, false) then
    raise exception 'Second class create failed: %', v_res;
  end if;
  v_class2_id := (v_res->'data'->>'id')::uuid;

  perform set_config('request.jwt.claims', json_build_object('sub', v_tu, 'role', 'authenticated')::text, true);
  v_res := public.rpc_deactivate_wali_kelas(v_wali, 'Uji TU tidak boleh', gen_random_uuid());
  if v_res->>'code' <> 'FORBIDDEN' then
    raise exception 'TU must not delete wali: %', v_res;
  end if;

  perform set_config('request.jwt.claims', json_build_object('sub', v_admin, 'role', 'authenticated')::text, true);
  v_res := public.rpc_deactivate_wali_kelas(v_wali, 'Uji hapus wali kelas', gen_random_uuid());
  if not coalesce((v_res->>'success')::boolean, false)
     or (v_res->'data'->>'classes_unassigned')::integer <> 1 then
    raise exception 'Wali deactivate failed: %', v_res;
  end if;

  v_res := public.rpc_list_staff(array['wali_kelas']::public.app_role[]);
  if exists (
    select 1
    from jsonb_array_elements(v_res->'data'->'staff') as s
    where s->>'id' = v_wali::text
  ) then
    raise exception 'Deactivated wali must leave active list: %', v_res;
  end if;

  v_res := public.rpc_delete_class(v_class2_id, 'Uji hapus kelas setelah wali', gen_random_uuid());
  if not coalesce((v_res->>'success')::boolean, false) then
    raise exception 'Second class delete failed: %', v_res;
  end if;
end;
$test$;

reset role;
rollback;
