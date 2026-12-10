-- Allow explicitly authorized student purge to remove append-only attendance
-- events, and expose a service-role RPC for full student account deletion.

create or replace function public.prevent_append_only_mutation()
returns trigger
language plpgsql
set search_path = pg_catalog
as $$
begin
  if tg_op = 'DELETE'
     and coalesce(current_setting('presisi7.allow_purge', true), '') = 'on' then
    return old;
  end if;

  if tg_op = 'UPDATE'
     and old.actor_id is not null
     and new.actor_id is null
     and (to_jsonb(old) - 'actor_id') = (to_jsonb(new) - 'actor_id') then
    return new;
  end if;

  raise exception using errcode = '55000', message = 'APPEND_ONLY_RECORD';
end;
$$;

create or replace function public.rpc_admin_purge_students(
  p_user_ids uuid[],
  p_actor_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_role public.app_role;
  v_correlation_id uuid := gen_random_uuid();
  v_student_ids uuid[] := array[]::uuid[];
  v_attachment_paths text[] := array[]::text[];
  v_qr_count integer := 0;
  v_event_count integer := 0;
  v_attendance_count integer := 0;
  v_request_count integer := 0;
  v_student_count integer := 0;
begin
  if p_user_ids is null or array_length(p_user_ids, 1) is null then
    return presisi7_private.response(false, 'VALIDATION_ERROR', 'Akun siswa wajib dipilih.', '{}'::jsonb, v_correlation_id);
  end if;

  select role into v_role
  from public.profiles
  where id = p_actor_id and is_active = true;

  if v_role is distinct from 'admin' then
    return presisi7_private.response(false, 'FORBIDDEN', 'Aksi purge hanya untuk admin aktif.', '{}'::jsonb, v_correlation_id);
  end if;

  select coalesce(array_agg(id), array[]::uuid[])
    into v_student_ids
  from public.students
  where user_id = any(p_user_ids);

  if array_length(v_student_ids, 1) is null then
    return presisi7_private.response(
      true,
      'STUDENTS_PURGED',
      'Tidak ada data siswa yang perlu dihapus.',
      jsonb_build_object('student_count', 0, 'attachment_paths', '[]'::jsonb),
      v_correlation_id
    );
  end if;

  perform set_config('presisi7.allow_purge', 'on', true);

  select coalesce(array_agg(attachment_path), array[]::text[])
    into v_attachment_paths
  from public.attendance_requests
  where student_id = any(v_student_ids)
    and attachment_path is not null;

  delete from public.qr_tokens where student_id = any(v_student_ids);
  get diagnostics v_qr_count = row_count;

  delete from public.attendance_events where student_id = any(v_student_ids);
  get diagnostics v_event_count = row_count;

  delete from public.attendance where student_id = any(v_student_ids);
  get diagnostics v_attendance_count = row_count;

  delete from public.attendance_requests where student_id = any(v_student_ids);
  get diagnostics v_request_count = row_count;

  delete from public.student_enrollments where student_id = any(v_student_ids);

  delete from public.students where id = any(v_student_ids);
  get diagnostics v_student_count = row_count;

  perform set_config('presisi7.allow_purge', 'off', true);

  perform presisi7_private.write_audit(
    p_actor_id,
    'student.purge',
    'students',
    null,
    null,
    jsonb_build_object(
      'student_count', v_student_count,
      'qr_count', v_qr_count,
      'attendance_event_count', v_event_count,
      'attendance_count', v_attendance_count,
      'request_count', v_request_count
    ),
    'Akun siswa dihapus permanen.',
    v_correlation_id
  );

  return presisi7_private.response(
    true,
    'STUDENTS_PURGED',
    'Data siswa dan kartu QR berhasil dihapus.',
    jsonb_build_object(
      'student_count', v_student_count,
      'qr_count', v_qr_count,
      'attendance_event_count', v_event_count,
      'attendance_count', v_attendance_count,
      'request_count', v_request_count,
      'attachment_paths', to_jsonb(v_attachment_paths)
    ),
    v_correlation_id
  );
end;
$$;

revoke all on function public.rpc_admin_purge_students(uuid[], uuid) from public, anon, authenticated;
grant execute on function public.rpc_admin_purge_students(uuid[], uuid) to service_role;
