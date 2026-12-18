-- Presisi7 | Migration 0070
-- Hapus data rekap kehadiran berdasarkan rentang tanggal.
--
-- Admin dapat menghapus catatan kehadiran beserta riwayat scan (attendance_events)
-- pada rentang tanggal tertentu. Data siswa, kelas, jadwal, kalender, pengajuan
-- izin/sakit, akun, dan pengaturan sekolah tidak ikut dihapus.
--
-- UI wajib menampilkan dampak penghapusan lebih dulu lewat
-- `rpc_attendance_delete_impact` dan meminta konfirmasi ketik frasa.

create or replace function public.rpc_attendance_delete_impact(
  p_start_date date,
  p_end_date date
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
  v_attendance integer := 0;
  v_events integer := 0;
  v_students integer := 0;
  v_classes integer := 0;
  v_by_status jsonb := '{}'::jsonb;
begin
  if v_uid is null then
    return presisi7_private.response(false, 'UNAUTHENTICATED', 'Sesi tidak valid.', '{}'::jsonb, v_correlation_id);
  end if;

  v_role := public.get_my_role();
  if v_role is distinct from 'admin' then
    return presisi7_private.response(false, 'FORBIDDEN', 'Hanya Admin yang dapat menghapus data kehadiran.', '{}'::jsonb, v_correlation_id);
  end if;

  if p_start_date is null or p_end_date is null then
    return presisi7_private.response(false, 'VALIDATION_ERROR', 'Tanggal mulai dan tanggal selesai wajib diisi.', '{}'::jsonb, v_correlation_id);
  end if;

  if p_end_date < p_start_date then
    return presisi7_private.response(false, 'VALIDATION_ERROR', 'Tanggal selesai tidak boleh sebelum tanggal mulai.', '{}'::jsonb, v_correlation_id);
  end if;

  select
    count(*),
    count(distinct a.student_id),
    count(distinct a.class_id)
  into v_attendance, v_students, v_classes
  from public.attendance a
  where a.attendance_date >= p_start_date
    and a.attendance_date <= p_end_date;

  select count(*) into v_events
  from public.attendance_events ev
  join public.attendance a on a.id = ev.attendance_id
  where a.attendance_date >= p_start_date
    and a.attendance_date <= p_end_date;

  select coalesce(jsonb_object_agg(s.status, s.total), '{}'::jsonb)
    into v_by_status
  from (
    select a.status::text as status, count(*)::integer as total
    from public.attendance a
    where a.attendance_date >= p_start_date
      and a.attendance_date <= p_end_date
    group by a.status
  ) s;

  return presisi7_private.response(
    true,
    'ATTENDANCE_DELETE_IMPACT',
    'Dampak penghapusan data kehadiran dihitung.',
    jsonb_build_object(
      'start_date', p_start_date,
      'end_date', p_end_date,
      'attendance', v_attendance,
      'attendance_events', v_events,
      'students', v_students,
      'classes', v_classes,
      'by_status', v_by_status
    ),
    v_correlation_id
  );
end;
$$;

revoke all on function public.rpc_attendance_delete_impact(date, date) from public, anon;
grant execute on function public.rpc_attendance_delete_impact(date, date) to authenticated;

create or replace function public.rpc_delete_attendance_range(
  p_start_date date,
  p_end_date date,
  p_reason text,
  p_confirmation text,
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
  v_key uuid := coalesce(p_idempotency_key, gen_random_uuid());
  v_reason text := trim(coalesce(p_reason, ''));
  v_confirmation text := upper(trim(coalesce(p_confirmation, '')));
  v_attendance integer := 0;
  v_events integer := 0;
  v_students integer := 0;
  v_classes integer := 0;
  v_by_status jsonb := '{}'::jsonb;
  v_fingerprint text;
  v_idem jsonb;
  v_deleted jsonb;
  v_stored jsonb;
begin
  if v_uid is null then
    return presisi7_private.response(false, 'UNAUTHENTICATED', 'Sesi tidak valid.', '{}'::jsonb, v_correlation_id);
  end if;

  v_role := public.get_my_role();
  if v_role is distinct from 'admin' then
    return presisi7_private.response(false, 'FORBIDDEN', 'Hanya Admin yang dapat menghapus data kehadiran.', '{}'::jsonb, v_correlation_id);
  end if;

  if p_start_date is null or p_end_date is null then
    return presisi7_private.response(false, 'VALIDATION_ERROR', 'Tanggal mulai dan tanggal selesai wajib diisi.', '{}'::jsonb, v_correlation_id);
  end if;

  if p_end_date < p_start_date then
    return presisi7_private.response(false, 'VALIDATION_ERROR', 'Tanggal selesai tidak boleh sebelum tanggal mulai.', '{}'::jsonb, v_correlation_id);
  end if;

  if v_confirmation <> 'HAPUS DATA KEHADIRAN' then
    return presisi7_private.response(false, 'VALIDATION_ERROR', 'Ketik HAPUS DATA KEHADIRAN untuk melanjutkan.', '{}'::jsonb, v_correlation_id);
  end if;

  if char_length(v_reason) < 5 then
    return presisi7_private.response(false, 'VALIDATION_ERROR', 'Alasan minimal 5 karakter wajib diisi.', '{}'::jsonb, v_correlation_id);
  end if;

  if char_length(v_reason) > 300 then
    return presisi7_private.response(false, 'VALIDATION_ERROR', 'Alasan maksimal 300 karakter.', '{}'::jsonb, v_correlation_id);
  end if;

  v_fingerprint := presisi7_private.fingerprint(array[
    'delete_attendance_range',
    p_start_date::text,
    p_end_date::text,
    v_reason,
    v_confirmation
  ]);
  v_idem := presisi7_private.check_idempotent(v_key, 'delete_attendance_range', v_fingerprint);
  if v_idem is not null then
    if v_idem->>'status' = 'conflict' then
      return presisi7_private.response(false, 'IDEMPOTENCY_CONFLICT', 'Idempotency key sudah dipakai untuk permintaan berbeda.', '{}'::jsonb, v_correlation_id);
    end if;
    if v_idem->'response' is null then
      return presisi7_private.response(false, 'CONFLICT', 'Permintaan dengan idempotency key ini masih diproses.', '{}'::jsonb, v_correlation_id);
    end if;
    return jsonb_set(v_idem->'response', '{data}', coalesce(v_idem->'response'->'data', '{}'::jsonb) || jsonb_build_object('replayed', true), true);
  end if;

  v_idem := presisi7_private.claim_idempotent(v_key, 'delete_attendance_range', v_fingerprint);
  if v_idem->>'status' = 'conflict' then
    return presisi7_private.response(false, 'IDEMPOTENCY_CONFLICT', 'Idempotency key sudah dipakai untuk permintaan berbeda.', '{}'::jsonb, v_correlation_id);
  end if;
  if v_idem->>'status' = 'replay' then
    if v_idem->>'response' is null then
      return presisi7_private.response(false, 'CONFLICT', 'Permintaan dengan idempotency key ini masih diproses.', '{}'::jsonb, v_correlation_id);
    end if;
    return jsonb_set(v_idem->'response', '{data}', coalesce(v_idem->'response'->'data', '{}'::jsonb) || jsonb_build_object('replayed', true), true);
  end if;

  select
    count(*),
    count(distinct a.student_id),
    count(distinct a.class_id)
  into v_attendance, v_students, v_classes
  from public.attendance a
  where a.attendance_date >= p_start_date
    and a.attendance_date <= p_end_date;

  select coalesce(jsonb_object_agg(s.status, s.total), '{}'::jsonb)
    into v_by_status
  from (
    select a.status::text as status, count(*)::integer as total
    from public.attendance a
    where a.attendance_date >= p_start_date
      and a.attendance_date <= p_end_date
    group by a.status
  ) s;

  begin
    perform set_config('presisi7.allow_purge', 'on', true);

    delete from public.attendance_events ev
    using public.attendance a
    where ev.attendance_id = a.id
      and a.attendance_date >= p_start_date
      and a.attendance_date <= p_end_date;
    get diagnostics v_events = row_count;

    delete from public.attendance a
    where a.attendance_date >= p_start_date
      and a.attendance_date <= p_end_date;
    get diagnostics v_attendance = row_count;

    perform set_config('presisi7.allow_purge', 'off', true);

    v_deleted := jsonb_build_object(
      'start_date', p_start_date,
      'end_date', p_end_date,
      'attendance', v_attendance,
      'attendance_events', v_events,
      'students', v_students,
      'classes', v_classes,
      'by_status', v_by_status
    );

    perform presisi7_private.write_audit(
      v_uid,
      'attendance.delete_range',
      'attendance',
      null,
      null,
      v_deleted,
      v_reason,
      v_correlation_id
    );
  exception
    when others then
      delete from presisi7_private.idempotency_keys where key = v_key;
      return presisi7_private.response(
        false,
        'DELETE_FAILED',
        'Hapus data kehadiran gagal dan dibatalkan. ' || sqlerrm,
        jsonb_build_object('start_date', p_start_date, 'end_date', p_end_date),
        v_correlation_id
      );
  end;

  v_stored := presisi7_private.response(
    true,
    'ATTENDANCE_RANGE_DELETED',
    'Data kehadiran pada rentang tanggal berhasil dihapus.',
    v_deleted || jsonb_build_object('replayed', false),
    v_correlation_id
  );

  perform presisi7_private.finish_idempotent(v_key, v_stored);
  return v_stored;
end;
$$;

revoke all on function public.rpc_delete_attendance_range(date, date, text, text, uuid) from public, anon;
grant execute on function public.rpc_delete_attendance_range(date, date, text, text, uuid) to authenticated;
