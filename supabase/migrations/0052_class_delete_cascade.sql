-- Presisi7 | Migration 0052
-- Hapus kelas yang sudah dipakai siswa, jadwal, atau riwayat kehadiran.
--
-- Sebelumnya `rpc_delete_class` hanya mencoba `delete from classes` lalu gagal
-- karena foreign key RESTRICT. Sekarang kelas dihapus bersama data turunannya
-- dalam satu transaksi: catatan kehadiran, event kehadiran, jadwal, entri
-- kalender yang menunjuk jadwal kelas, dan pendaftaran siswa di kelas tersebut.
-- Data siswa sendiri TIDAK dihapus; siswa hanya kehilangan pendaftaran kelas.
--
-- Penghapusan bersifat permanen. UI wajib menampilkan dampaknya lebih dulu lewat
-- `rpc_class_delete_impact` agar admin tahu berapa riwayat yang ikut terhapus.

create or replace function public.rpc_class_delete_impact(p_class_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_uid uuid := (select auth.uid());
  v_role public.app_role;
  v_correlation_id uuid := gen_random_uuid();
  v_class public.classes%rowtype;
  v_students integer := 0;
  v_schedules integer := 0;
  v_attendance integer := 0;
  v_attendance_events integer := 0;
  v_calendar integer := 0;
begin
  if v_uid is null then
    return presisi7_private.response(false, 'UNAUTHENTICATED', 'Sesi tidak valid.', '{}'::jsonb, v_correlation_id);
  end if;

  v_role := public.get_my_role();
  if v_role is null or v_role not in ('admin', 'petugas_tu') then
    return presisi7_private.response(false, 'FORBIDDEN', 'Hanya admin/TU yang dapat menghapus kelas.', '{}'::jsonb, v_correlation_id);
  end if;

  select * into v_class from public.classes where id = p_class_id;
  if not found then
    return presisi7_private.response(false, 'NOT_FOUND', 'Kelas tidak ditemukan.', '{}'::jsonb, v_correlation_id);
  end if;

  select count(distinct e.student_id) into v_students
  from public.student_enrollments e
  where e.class_id = v_class.id;

  select count(*) into v_schedules
  from public.schedules s
  where s.class_id = v_class.id;

  select count(*) into v_attendance
  from public.attendance a
  where a.class_id = v_class.id;

  select count(*) into v_attendance_events
  from public.attendance_events ev
  join public.attendance a on a.id = ev.attendance_id
  where a.class_id = v_class.id;

  select count(*) into v_calendar
  from public.school_calendar sc
  join public.schedules s on s.id = sc.schedule_id
  where s.class_id = v_class.id;

  return presisi7_private.response(
    true,
    'CLASS_DELETE_IMPACT',
    'Dampak penghapusan kelas dihitung.',
    jsonb_build_object(
      'class_id', v_class.id,
      'class_name', v_class.name,
      'students', v_students,
      'schedules', v_schedules,
      'attendance', v_attendance,
      'attendance_events', v_attendance_events,
      'calendar_entries', v_calendar
    ),
    v_correlation_id
  );
end;
$$;

revoke all on function public.rpc_class_delete_impact(uuid) from public, anon;
grant execute on function public.rpc_class_delete_impact(uuid) to authenticated;

create or replace function public.rpc_delete_class(
  p_class_id uuid,
  p_reason text,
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
  v_class public.classes%rowtype;
  v_students integer := 0;
  v_schedules integer := 0;
  v_attendance integer := 0;
  v_attendance_events integer := 0;
  v_calendar integer := 0;
  v_impact jsonb;
  v_fingerprint text;
  v_idem jsonb;
  v_stored jsonb;
begin
  if v_uid is null then
    return presisi7_private.response(false, 'UNAUTHENTICATED', 'Sesi tidak valid.', '{}'::jsonb, v_correlation_id);
  end if;

  v_role := public.get_my_role();
  if v_role is null or v_role not in ('admin', 'petugas_tu') then
    return presisi7_private.response(false, 'FORBIDDEN', 'Hanya admin/TU yang dapat menghapus kelas.', '{}'::jsonb, v_correlation_id);
  end if;

  if p_class_id is null or char_length(trim(coalesce(p_reason, ''))) < 5 then
    return presisi7_private.response(false, 'VALIDATION_ERROR', 'Kelas dan alasan minimal 5 karakter wajib diisi.', '{}'::jsonb, v_correlation_id);
  end if;

  v_fingerprint := presisi7_private.fingerprint(array['delete_class', p_class_id::text, trim(p_reason)]);
  v_idem := presisi7_private.check_idempotent(p_idempotency_key, 'delete_class', v_fingerprint);
  if v_idem is not null then
    if v_idem->>'status' = 'conflict' then
      return presisi7_private.response(false, 'IDEMPOTENCY_CONFLICT', 'Idempotency key sudah dipakai untuk permintaan berbeda.', '{}'::jsonb, v_correlation_id);
    end if;
    if v_idem->'response' is null then
      return presisi7_private.response(false, 'CONFLICT', 'Permintaan dengan idempotency key ini masih diproses.', '{}'::jsonb, v_correlation_id);
    end if;
    return jsonb_set(v_idem->'response', '{data}', coalesce(v_idem->'response'->'data', '{}'::jsonb) || jsonb_build_object('replayed', true), true);
  end if;

  select * into v_class from public.classes where id = p_class_id for update;
  if not found then
    return presisi7_private.response(false, 'NOT_FOUND', 'Kelas tidak ditemukan.', '{}'::jsonb, v_correlation_id);
  end if;

  v_idem := presisi7_private.claim_idempotent(p_idempotency_key, 'delete_class', v_fingerprint);
  if v_idem->>'status' = 'conflict' then
    return presisi7_private.response(false, 'IDEMPOTENCY_CONFLICT', 'Idempotency key sudah dipakai untuk permintaan berbeda.', '{}'::jsonb, v_correlation_id);
  end if;
  if v_idem->>'status' = 'replay' then
    if v_idem->>'response' is null then
      return presisi7_private.response(false, 'CONFLICT', 'Permintaan dengan idempotency key ini masih diproses.', '{}'::jsonb, v_correlation_id);
    end if;
    return jsonb_set(v_idem->'response', '{data}', coalesce(v_idem->'response'->'data', '{}'::jsonb) || jsonb_build_object('replayed', true), true);
  end if;

  select count(distinct e.student_id) into v_students
  from public.student_enrollments e
  where e.class_id = v_class.id;

  select count(*) into v_schedules
  from public.schedules s
  where s.class_id = v_class.id;

  select count(*) into v_attendance
  from public.attendance a
  where a.class_id = v_class.id;

  select count(*) into v_attendance_events
  from public.attendance_events ev
  join public.attendance a on a.id = ev.attendance_id
  where a.class_id = v_class.id;

  select count(*) into v_calendar
  from public.school_calendar sc
  join public.schedules s on s.id = sc.schedule_id
  where s.class_id = v_class.id;

  v_impact := jsonb_build_object(
    'students', v_students,
    'schedules', v_schedules,
    'attendance', v_attendance,
    'attendance_events', v_attendance_events,
    'calendar_entries', v_calendar
  );

  begin
    perform set_config('presisi7.allow_purge', 'on', true);

    delete from public.attendance_events ev
    using public.attendance a
    where ev.attendance_id = a.id
      and a.class_id = v_class.id;

    delete from public.school_calendar sc
    using public.schedules s
    where sc.schedule_id = s.id
      and s.class_id = v_class.id;

    delete from public.attendance a where a.class_id = v_class.id;

    delete from public.schedules s where s.class_id = v_class.id;

    delete from public.student_enrollments e where e.class_id = v_class.id;

    delete from public.classes where id = v_class.id;

    perform presisi7_private.write_audit(
      v_uid,
      'class.delete',
      'classes',
      v_class.id,
      jsonb_build_object(
        'id', v_class.id,
        'name', v_class.name,
        'academic_year_id', v_class.academic_year_id,
        'impact', v_impact
      ),
      null,
      trim(p_reason),
      v_correlation_id
    );
  exception
    when foreign_key_violation then
      delete from presisi7_private.idempotency_keys where key = p_idempotency_key;
      return presisi7_private.response(false, 'CONFLICT', 'Kelas masih dipakai data lain yang tidak dapat dihapus otomatis. Pindahkan data terkait lalu coba lagi.', '{}'::jsonb, v_correlation_id);
  end;

  v_stored := presisi7_private.response(
    true,
    'CLASS_DELETED',
    'Kelas berhasil dihapus.',
    jsonb_build_object(
      'id', v_class.id,
      'name', v_class.name,
      'impact', v_impact,
      'replayed', false
    ),
    v_correlation_id
  );

  perform presisi7_private.finish_idempotent(p_idempotency_key, v_stored);
  return v_stored;
end;
$$;

revoke all on function public.rpc_delete_class(uuid, text, uuid) from public, anon;
grant execute on function public.rpc_delete_class(uuid, text, uuid) to authenticated;
