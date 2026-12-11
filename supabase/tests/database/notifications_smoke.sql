-- Presisi7 | In-app notifications smoke test
-- Run against a development database only. Everything is rolled back.
--   supabase db query --linked --file supabase/tests/database/notifications_smoke.sql

begin;

insert into auth.users (
  id, instance_id, aud, role, email, encrypted_password,
  email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at
)
values
  ('4a0a0a0a-1111-4111-8111-111111111111', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'admin.notif@presisi7.invalid', '', now(), '{"provider":"email","providers":["email"]}'::jsonb, '{}'::jsonb, now(), now()),
  ('4b0b0b0b-2222-4222-8222-222222222222', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'wali.notif@presisi7.invalid', '', now(), '{"provider":"email","providers":["email"]}'::jsonb, '{}'::jsonb, now(), now()),
  ('4c0c0c0c-3333-4333-8333-333333333333', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'siswa.notif@presisi7.invalid', '', now(), '{"provider":"email","providers":["email"]}'::jsonb, '{}'::jsonb, now(), now());

insert into public.profiles (id, full_name, role) values
  ('4a0a0a0a-1111-4111-8111-111111111111', 'Admin Notifikasi Uji', 'admin'),
  ('4b0b0b0b-2222-4222-8222-222222222222', 'Wali Notifikasi Uji', 'wali_kelas'),
  ('4c0c0c0c-3333-4333-8333-333333333333', 'Siswa Notifikasi Uji', 'siswa');

insert into public.academic_years (id, name, start_date, end_date, is_active)
values ('4d0d0d0d-4444-4444-8444-444444444444', 'Uji Notifikasi 2099', '2099-01-01', '2099-12-31', false);

insert into public.classes (id, academic_year_id, name, grade_level, homeroom_teacher_id)
values ('4e0e0e0e-5555-4555-8555-555555555555', '4d0d0d0d-4444-4444-8444-444444444444', 'Kelas Notifikasi Uji', 10, '4b0b0b0b-2222-4222-8222-222222222222');

insert into public.students (id, user_id, nis, full_name)
values ('4f0f0f0f-6666-4666-8666-666666666666', '4c0c0c0c-3333-4333-8333-333333333333', 'QA-NOTIF-1', 'Siswa Notifikasi Uji');

insert into public.student_enrollments (student_id, class_id, academic_year_id, effective_from)
values ('4f0f0f0f-6666-4666-8666-666666666666', '4e0e0e0e-5555-4555-8555-555555555555', '4d0d0d0d-4444-4444-8444-444444444444', '2099-01-01');

insert into public.attendance_requests (
  id, student_id, request_type, start_date, end_date, reason, status, submitted_by
)
values (
  '51111111-7777-4777-8777-777777777777',
  '4f0f0f0f-6666-4666-8666-666666666666',
  'izin',
  '2099-06-01',
  '2099-06-01',
  'Keperluan keluarga uji notifikasi',
  'pending',
  '4c0c0c0c-3333-4333-8333-333333333333'
);

-- Fixture and first assertions run as owner.
do $$
declare
  v_admin_notif uuid;
  v_homeroom_notif integer;
  v_admin_count integer;
  v_student_count integer;
begin
  select count(*) into v_admin_count
  from public.notifications
  where recipient_id = '4a0a0a0a-1111-4111-8111-111111111111'
    and type = 'request.new';

  select count(*) into v_homeroom_notif
  from public.notifications
  where recipient_id = '4b0b0b0b-2222-4222-8222-222222222222'
    and type = 'request.new';

  select count(*) into v_student_count
  from public.notifications
  where recipient_id = '4c0c0c0c-3333-4333-8333-333333333333'
    and type = 'request.new';

  if v_admin_count <> 1 then
    raise exception 'Admin must receive exactly one new-request notification, got %', v_admin_count;
  end if;
  if v_homeroom_notif <> 1 then
    raise exception 'Homeroom teacher must receive exactly one new-request notification, got %', v_homeroom_notif;
  end if;
  if v_student_count <> 0 then
    raise exception 'Submitter must not receive the new-request notification, got %', v_student_count;
  end if;

  select id into v_admin_notif
  from public.notifications
  where recipient_id = '4a0a0a0a-1111-4111-8111-111111111111'
    and type = 'request.new'
  limit 1;

  perform set_config('p7.admin_notif_id', v_admin_notif::text, true);
end;
$$;

-- Student cannot read another recipient's notification or write directly.
set local role authenticated;

do $$
declare
  v_student uuid := '4c0c0c0c-3333-4333-8333-333333333333';
  v_admin_notif uuid := current_setting('p7.admin_notif_id')::uuid;
  v_visible integer;
  v_direct integer;
  v_res jsonb;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', v_student, 'role', 'authenticated')::text, true);

  select count(*) into v_visible
  from public.notifications
  where type = 'request.new';
  if v_visible <> 0 then
    raise exception 'Student must not see the new-request notification, saw %', v_visible;
  end if;

  select count(*) into v_visible from public.notifications;
  if v_visible <> 1 then
    raise exception 'Student must only see the welcome notification, saw %', v_visible;
  end if;

  v_res := public.rpc_mark_all_notifications_read();
  if (v_res->'data'->>'updated_count')::integer <> 1 then
    raise exception 'Welcome notification must be the only unread row: %', v_res;
  end if;

  select count(*) into v_direct from public.notifications where id = v_admin_notif;
  if v_direct <> 0 then
    raise exception 'RLS must hide notifications of other recipients';
  end if;

  begin
    insert into public.notifications (recipient_id, type, title)
    values (v_student, 'test.insert', 'Tidak boleh');
    raise exception 'Direct insert must be denied';
  exception when insufficient_privilege then
    null;
  end;

  begin
    update public.notifications set is_read = true where recipient_id = v_student;
    raise exception 'Direct update must be denied';
  exception when insufficient_privilege then
    null;
  end;
end;
$$;

reset role;

-- Reviewing the request must notify the student and the homeroom teacher.
update public.attendance_requests
set status = 'approved',
    reviewed_by = '4a0a0a0a-1111-4111-8111-111111111111',
    reviewed_at = now(),
    review_notes = 'Disetujui untuk uji notifikasi'
where id = '51111111-7777-4777-8777-777777777777';

do $$
declare
  v_notif uuid;
  v_admin_review integer;
begin
  select count(*) into v_admin_review
  from public.notifications
  where recipient_id = '4a0a0a0a-1111-4111-8111-111111111111'
    and type = 'request.approved';

  if v_admin_review <> 0 then
    raise exception 'Reviewer must not be notified about their own decision, got %', v_admin_review;
  end if;

  select id into v_notif
  from public.notifications
  where recipient_id = '4c0c0c0c-3333-4333-8333-333333333333'
    and type = 'request.approved'
  limit 1;

  if v_notif is null then
    raise exception 'Submitter must be notified when the request is reviewed';
  end if;

  perform set_config('p7.student_notif_id', v_notif::text, true);
end;
$$;

-- Student reads and acknowledges their own notification.
set local role authenticated;

do $$
declare
  v_student uuid := '4c0c0c0c-3333-4333-8333-333333333333';
  v_own uuid := current_setting('p7.student_notif_id')::uuid;
  v_admin_notif uuid := current_setting('p7.admin_notif_id')::uuid;
  v_res jsonb;
  v_count integer;
  v_is_read boolean;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', v_student, 'role', 'authenticated')::text, true);

  select count(*) into v_count from public.notifications;
  if v_count <> 2 then
    raise exception 'Student must see the welcome and approved notifications, saw %', v_count;
  end if;

  select count(*) into v_count
  from public.notifications
  where type = 'request.approved';
  if v_count <> 1 then
    raise exception 'Student must see exactly one approved notification, saw %', v_count;
  end if;

  v_res := public.rpc_mark_notification_read(v_own);
  if v_res->>'code' <> 'NOTIFICATION_READ' then
    raise exception 'Marking own notification must succeed: %', v_res;
  end if;

  select is_read into v_is_read from public.notifications where id = v_own;
  if v_is_read is not true then
    raise exception 'Notification must be marked as read';
  end if;

  v_res := public.rpc_mark_notification_read(v_own);
  if v_res->>'code' <> 'NOTIFICATION_ALREADY_READ' then
    raise exception 'Second read must be idempotent: %', v_res;
  end if;

  v_res := public.rpc_mark_notification_read(v_admin_notif);
  if v_res->>'code' <> 'NOT_FOUND' then
    raise exception 'Marking another user notification must fail: %', v_res;
  end if;

  v_res := public.rpc_mark_all_notifications_read();
  if (v_res->'data'->>'updated_count')::integer <> 0 then
    raise exception 'No unread rows must remain: %', v_res;
  end if;
end;
$$;

reset role;

do $$
declare
  v_admin_read boolean;
begin
  select is_read into v_admin_read
  from public.notifications
  where id = current_setting('p7.admin_notif_id')::uuid;

  if v_admin_read is not false then
    raise exception 'Another user must not be able to change the admin notification';
  end if;
end;
$$;

rollback;
