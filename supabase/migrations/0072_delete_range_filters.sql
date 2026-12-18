-- Presisi7 | Migration 0072
-- Filter kelas untuk hapus data kehadiran dan filter status/jenis/kelas untuk
-- hapus riwayat pengajuan izin/sakit.
--
-- Perubahan hanya menambah parameter opsional pada RPC 0070 dan 0071.
-- Perilaku bawaan tetap sama: tanpa filter berarti seluruh kelas/status/jenis.

-- ---------------------------------------------------------------------------
-- Hapus data kehadiran per rentang tanggal + filter kelas
-- ---------------------------------------------------------------------------

drop function if exists public.rpc_attendance_delete_impact(date, date);
drop function if exists public.rpc_delete_attendance_range(date, date, text, text, uuid);

create or replace function public.rpc_attendance_delete_impact(
  p_start_date date,
  p_end_date date,
  p_class_id uuid default null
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

  if p_class_id is not null and not exists (
    select 1 from public.classes c where c.id = p_class_id
  ) then
    return presisi7_private.response(false, 'VALIDATION_ERROR', 'Kelas tidak ditemukan.', '{}'::jsonb, v_correlation_id);
  end if;

  select
    count(*),
    count(distinct a.student_id),
    count(distinct a.class_id)
  into v_attendance, v_students, v_classes
  from public.attendance a
  where a.attendance_date >= p_start_date
    and a.attendance_date <= p_end_date
    and (p_class_id is null or a.class_id = p_class_id);

  select count(*) into v_events
  from public.attendance_events ev
  join public.attendance a on a.id = ev.attendance_id
  where a.attendance_date >= p_start_date
    and a.attendance_date <= p_end_date
    and (p_class_id is null or a.class_id = p_class_id);

  select coalesce(jsonb_object_agg(s.status, s.total), '{}'::jsonb)
    into v_by_status
  from (
    select a.status::text as status, count(*)::integer as total
    from public.attendance a
    where a.attendance_date >= p_start_date
      and a.attendance_date <= p_end_date
      and (p_class_id is null or a.class_id = p_class_id)
    group by a.status
  ) s;

  return presisi7_private.response(
    true,
    'ATTENDANCE_DELETE_IMPACT',
    'Dampak penghapusan data kehadiran dihitung.',
    jsonb_build_object(
      'start_date', p_start_date,
      'end_date', p_end_date,
      'class_id', p_class_id,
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

revoke all on function public.rpc_attendance_delete_impact(date, date, uuid) from public, anon;
grant execute on function public.rpc_attendance_delete_impact(date, date, uuid) to authenticated;

create or replace function public.rpc_delete_attendance_range(
  p_start_date date,
  p_end_date date,
  p_reason text,
  p_confirmation text,
  p_idempotency_key uuid default gen_random_uuid(),
  p_class_id uuid default null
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

  if p_class_id is not null and not exists (
    select 1 from public.classes c where c.id = p_class_id
  ) then
    return presisi7_private.response(false, 'VALIDATION_ERROR', 'Kelas tidak ditemukan.', '{}'::jsonb, v_correlation_id);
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
    coalesce(p_class_id::text, ''),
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
    and a.attendance_date <= p_end_date
    and (p_class_id is null or a.class_id = p_class_id);

  select coalesce(jsonb_object_agg(s.status, s.total), '{}'::jsonb)
    into v_by_status
  from (
    select a.status::text as status, count(*)::integer as total
    from public.attendance a
    where a.attendance_date >= p_start_date
      and a.attendance_date <= p_end_date
      and (p_class_id is null or a.class_id = p_class_id)
    group by a.status
  ) s;

  begin
    perform set_config('presisi7.allow_purge', 'on', true);

    delete from public.attendance_events ev
    using public.attendance a
    where ev.attendance_id = a.id
      and a.attendance_date >= p_start_date
      and a.attendance_date <= p_end_date
      and (p_class_id is null or a.class_id = p_class_id);
    get diagnostics v_events = row_count;

    delete from public.attendance a
    where a.attendance_date >= p_start_date
      and a.attendance_date <= p_end_date
      and (p_class_id is null or a.class_id = p_class_id);
    get diagnostics v_attendance = row_count;

    perform set_config('presisi7.allow_purge', 'off', true);

    v_deleted := jsonb_build_object(
      'start_date', p_start_date,
      'end_date', p_end_date,
      'class_id', p_class_id,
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

revoke all on function public.rpc_delete_attendance_range(date, date, text, text, uuid, uuid) from public, anon;
grant execute on function public.rpc_delete_attendance_range(date, date, text, text, uuid, uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- Hapus riwayat pengajuan per rentang tanggal + filter status/jenis/kelas
-- ---------------------------------------------------------------------------

drop function if exists public.rpc_request_delete_impact(date, date);
drop function if exists public.rpc_delete_attendance_requests_range(date, date, text, text, uuid);

create or replace function public.rpc_request_delete_impact(
  p_start_date date,
  p_end_date date,
  p_status text default 'all',
  p_request_type text default 'all',
  p_class_id uuid default null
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
  v_status text := lower(coalesce(nullif(trim(p_status), ''), 'all'));
  v_type text := lower(coalesce(nullif(trim(p_request_type), ''), 'all'));
  v_requests integer := 0;
  v_attachments integer := 0;
  v_students integer := 0;
  v_pending integer := 0;
  v_by_type jsonb := '{}'::jsonb;
  v_by_status jsonb := '{}'::jsonb;
begin
  if v_uid is null then
    return presisi7_private.response(false, 'UNAUTHENTICATED', 'Sesi tidak valid.', '{}'::jsonb, v_correlation_id);
  end if;

  v_role := public.get_my_role();
  if v_role is distinct from 'admin' then
    return presisi7_private.response(false, 'FORBIDDEN', 'Hanya Admin yang dapat menghapus riwayat pengajuan.', '{}'::jsonb, v_correlation_id);
  end if;

  if p_start_date is null or p_end_date is null then
    return presisi7_private.response(false, 'VALIDATION_ERROR', 'Tanggal mulai dan tanggal selesai wajib diisi.', '{}'::jsonb, v_correlation_id);
  end if;

  if p_end_date < p_start_date then
    return presisi7_private.response(false, 'VALIDATION_ERROR', 'Tanggal selesai tidak boleh sebelum tanggal mulai.', '{}'::jsonb, v_correlation_id);
  end if;

  if p_end_date - p_start_date > 366 then
    return presisi7_private.response(false, 'VALIDATION_ERROR', 'Rentang tanggal maksimal 366 hari.', '{}'::jsonb, v_correlation_id);
  end if;

  if v_status not in ('all', 'pending', 'approved', 'rejected') then
    return presisi7_private.response(false, 'VALIDATION_ERROR', 'Status pengajuan tidak valid.', '{}'::jsonb, v_correlation_id);
  end if;

  if v_type not in ('all', 'izin', 'sakit') then
    return presisi7_private.response(false, 'VALIDATION_ERROR', 'Jenis pengajuan tidak valid.', '{}'::jsonb, v_correlation_id);
  end if;

  if p_class_id is not null and not exists (
    select 1 from public.classes c where c.id = p_class_id
  ) then
    return presisi7_private.response(false, 'VALIDATION_ERROR', 'Kelas tidak ditemukan.', '{}'::jsonb, v_correlation_id);
  end if;

  select
    count(*),
    count(r.attachment_path),
    count(distinct r.student_id),
    count(*) filter (where r.status = 'pending')
  into v_requests, v_attachments, v_students, v_pending
  from public.attendance_requests r
  where r.end_date >= p_start_date
    and r.start_date <= p_end_date
    and (v_status = 'all' or r.status::text = v_status)
    and (v_type = 'all' or r.request_type::text = v_type)
    and (
      p_class_id is null
      or exists (
        select 1
        from presisi7_private.resolve_effective_enrollment(r.student_id, r.start_date) en
        where en.class_id = p_class_id
      )
    );

  select coalesce(jsonb_object_agg(t.request_type, t.total), '{}'::jsonb)
    into v_by_type
  from (
    select r.request_type::text as request_type, count(*)::integer as total
    from public.attendance_requests r
    where r.end_date >= p_start_date
      and r.start_date <= p_end_date
      and (v_status = 'all' or r.status::text = v_status)
      and (v_type = 'all' or r.request_type::text = v_type)
      and (
        p_class_id is null
        or exists (
          select 1
          from presisi7_private.resolve_effective_enrollment(r.student_id, r.start_date) en
          where en.class_id = p_class_id
        )
      )
    group by r.request_type
  ) t;

  select coalesce(jsonb_object_agg(t.status, t.total), '{}'::jsonb)
    into v_by_status
  from (
    select r.status::text as status, count(*)::integer as total
    from public.attendance_requests r
    where r.end_date >= p_start_date
      and r.start_date <= p_end_date
      and (v_status = 'all' or r.status::text = v_status)
      and (v_type = 'all' or r.request_type::text = v_type)
      and (
        p_class_id is null
        or exists (
          select 1
          from presisi7_private.resolve_effective_enrollment(r.student_id, r.start_date) en
          where en.class_id = p_class_id
        )
      )
    group by r.status
  ) t;

  return presisi7_private.response(
    true,
    'REQUEST_DELETE_IMPACT',
    'Dampak penghapusan riwayat pengajuan dihitung.',
    jsonb_build_object(
      'start_date', p_start_date,
      'end_date', p_end_date,
      'status', v_status,
      'request_type', v_type,
      'class_id', p_class_id,
      'requests', v_requests,
      'attachments', v_attachments,
      'students', v_students,
      'pending', v_pending,
      'by_type', v_by_type,
      'by_status', v_by_status
    ),
    v_correlation_id
  );
end;
$$;

revoke all on function public.rpc_request_delete_impact(date, date, text, text, uuid) from public, anon;
grant execute on function public.rpc_request_delete_impact(date, date, text, text, uuid) to authenticated;

create or replace function public.rpc_delete_attendance_requests_range(
  p_start_date date,
  p_end_date date,
  p_reason text,
  p_confirmation text,
  p_idempotency_key uuid default gen_random_uuid(),
  p_status text default 'all',
  p_request_type text default 'all',
  p_class_id uuid default null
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
  v_status text := lower(coalesce(nullif(trim(p_status), ''), 'all'));
  v_type text := lower(coalesce(nullif(trim(p_request_type), ''), 'all'));
  v_requests integer := 0;
  v_attachments integer := 0;
  v_students integer := 0;
  v_pending integer := 0;
  v_detached integer := 0;
  v_by_type jsonb := '{}'::jsonb;
  v_by_status jsonb := '{}'::jsonb;
  v_attachment_paths text[] := array[]::text[];
  v_deleted jsonb;
  v_fingerprint text;
  v_idem jsonb;
  v_stored jsonb;
begin
  if v_uid is null then
    return presisi7_private.response(false, 'UNAUTHENTICATED', 'Sesi tidak valid.', '{}'::jsonb, v_correlation_id);
  end if;

  v_role := public.get_my_role();
  if v_role is distinct from 'admin' then
    return presisi7_private.response(false, 'FORBIDDEN', 'Hanya Admin yang dapat menghapus riwayat pengajuan.', '{}'::jsonb, v_correlation_id);
  end if;

  if p_start_date is null or p_end_date is null then
    return presisi7_private.response(false, 'VALIDATION_ERROR', 'Tanggal mulai dan tanggal selesai wajib diisi.', '{}'::jsonb, v_correlation_id);
  end if;

  if p_end_date < p_start_date then
    return presisi7_private.response(false, 'VALIDATION_ERROR', 'Tanggal selesai tidak boleh sebelum tanggal mulai.', '{}'::jsonb, v_correlation_id);
  end if;

  if p_end_date - p_start_date > 366 then
    return presisi7_private.response(false, 'VALIDATION_ERROR', 'Rentang tanggal maksimal 366 hari.', '{}'::jsonb, v_correlation_id);
  end if;

  if v_status not in ('all', 'pending', 'approved', 'rejected') then
    return presisi7_private.response(false, 'VALIDATION_ERROR', 'Status pengajuan tidak valid.', '{}'::jsonb, v_correlation_id);
  end if;

  if v_type not in ('all', 'izin', 'sakit') then
    return presisi7_private.response(false, 'VALIDATION_ERROR', 'Jenis pengajuan tidak valid.', '{}'::jsonb, v_correlation_id);
  end if;

  if p_class_id is not null and not exists (
    select 1 from public.classes c where c.id = p_class_id
  ) then
    return presisi7_private.response(false, 'VALIDATION_ERROR', 'Kelas tidak ditemukan.', '{}'::jsonb, v_correlation_id);
  end if;

  if v_confirmation <> 'HAPUS DATA PENGAJUAN' then
    return presisi7_private.response(false, 'VALIDATION_ERROR', 'Ketik HAPUS DATA PENGAJUAN untuk melanjutkan.', '{}'::jsonb, v_correlation_id);
  end if;

  if char_length(v_reason) < 5 then
    return presisi7_private.response(false, 'VALIDATION_ERROR', 'Alasan minimal 5 karakter wajib diisi.', '{}'::jsonb, v_correlation_id);
  end if;

  if char_length(v_reason) > 300 then
    return presisi7_private.response(false, 'VALIDATION_ERROR', 'Alasan maksimal 300 karakter.', '{}'::jsonb, v_correlation_id);
  end if;

  v_fingerprint := presisi7_private.fingerprint(array[
    'delete_attendance_requests_range',
    p_start_date::text,
    p_end_date::text,
    v_status,
    v_type,
    coalesce(p_class_id::text, ''),
    v_reason,
    v_confirmation
  ]);
  v_idem := presisi7_private.check_idempotent(v_key, 'delete_attendance_requests_range', v_fingerprint);
  if v_idem is not null then
    if v_idem->>'status' = 'conflict' then
      return presisi7_private.response(false, 'IDEMPOTENCY_CONFLICT', 'Idempotency key sudah dipakai untuk permintaan berbeda.', '{}'::jsonb, v_correlation_id);
    end if;
    if v_idem->'response' is null then
      return presisi7_private.response(false, 'CONFLICT', 'Permintaan dengan idempotency key ini masih diproses.', '{}'::jsonb, v_correlation_id);
    end if;
    return jsonb_set(v_idem->'response', '{data}', coalesce(v_idem->'response'->'data', '{}'::jsonb) || jsonb_build_object('replayed', true), true);
  end if;

  v_idem := presisi7_private.claim_idempotent(v_key, 'delete_attendance_requests_range', v_fingerprint);
  if v_idem->>'status' = 'conflict' then
    return presisi7_private.response(false, 'IDEMPOTENCY_CONFLICT', 'Idempotency key sudah dipakai untuk permintaan berbeda.', '{}'::jsonb, v_correlation_id);
  end if;
  if v_idem->>'status' = 'replay' then
    if v_idem->>'response' is null then
      return presisi7_private.response(false, 'CONFLICT', 'Permintaan dengan idempotency key ini masih diproses.', '{}'::jsonb, v_correlation_id);
    end if;
    return jsonb_set(v_idem->'response', '{data}', coalesce(v_idem->'response'->'data', '{}'::jsonb) || jsonb_build_object('replayed', true), true);
  end if;

  perform 1
  from public.attendance_requests r
  where r.end_date >= p_start_date
    and r.start_date <= p_end_date
    and (v_status = 'all' or r.status::text = v_status)
    and (v_type = 'all' or r.request_type::text = v_type)
    and (
      p_class_id is null
      or exists (
        select 1
        from presisi7_private.resolve_effective_enrollment(r.student_id, r.start_date) en
        where en.class_id = p_class_id
      )
    )
  for update;

  select
    count(*),
    count(r.attachment_path),
    count(distinct r.student_id),
    count(*) filter (where r.status = 'pending'),
    coalesce(array_agg(r.attachment_path order by r.attachment_path) filter (where r.attachment_path is not null), array[]::text[])
  into v_requests, v_attachments, v_students, v_pending, v_attachment_paths
  from public.attendance_requests r
  where r.end_date >= p_start_date
    and r.start_date <= p_end_date
    and (v_status = 'all' or r.status::text = v_status)
    and (v_type = 'all' or r.request_type::text = v_type)
    and (
      p_class_id is null
      or exists (
        select 1
        from presisi7_private.resolve_effective_enrollment(r.student_id, r.start_date) en
        where en.class_id = p_class_id
      )
    );

  select coalesce(jsonb_object_agg(t.request_type, t.total), '{}'::jsonb)
    into v_by_type
  from (
    select r.request_type::text as request_type, count(*)::integer as total
    from public.attendance_requests r
    where r.end_date >= p_start_date
      and r.start_date <= p_end_date
      and (v_status = 'all' or r.status::text = v_status)
      and (v_type = 'all' or r.request_type::text = v_type)
      and (
        p_class_id is null
        or exists (
          select 1
          from presisi7_private.resolve_effective_enrollment(r.student_id, r.start_date) en
          where en.class_id = p_class_id
        )
      )
    group by r.request_type
  ) t;

  select coalesce(jsonb_object_agg(t.status, t.total), '{}'::jsonb)
    into v_by_status
  from (
    select r.status::text as status, count(*)::integer as total
    from public.attendance_requests r
    where r.end_date >= p_start_date
      and r.start_date <= p_end_date
      and (v_status = 'all' or r.status::text = v_status)
      and (v_type = 'all' or r.request_type::text = v_type)
      and (
        p_class_id is null
        or exists (
          select 1
          from presisi7_private.resolve_effective_enrollment(r.student_id, r.start_date) en
          where en.class_id = p_class_id
        )
      )
    group by r.status
  ) t;

  begin
    update public.attendance a
    set attendance_request_id = null
    where a.attendance_request_id in (
      select r.id
      from public.attendance_requests r
      where r.end_date >= p_start_date
        and r.start_date <= p_end_date
        and (v_status = 'all' or r.status::text = v_status)
        and (v_type = 'all' or r.request_type::text = v_type)
        and (
          p_class_id is null
          or exists (
            select 1
            from presisi7_private.resolve_effective_enrollment(r.student_id, r.start_date) en
            where en.class_id = p_class_id
          )
        )
    );
    get diagnostics v_detached = row_count;

    delete from public.attendance_requests r
    where r.end_date >= p_start_date
      and r.start_date <= p_end_date
      and (v_status = 'all' or r.status::text = v_status)
      and (v_type = 'all' or r.request_type::text = v_type)
      and (
        p_class_id is null
        or exists (
          select 1
          from presisi7_private.resolve_effective_enrollment(r.student_id, r.start_date) en
          where en.class_id = p_class_id
        )
      );
    get diagnostics v_requests = row_count;

    v_deleted := jsonb_build_object(
      'start_date', p_start_date,
      'end_date', p_end_date,
      'status', v_status,
      'request_type', v_type,
      'class_id', p_class_id,
      'requests', v_requests,
      'attachments', v_attachments,
      'attachment_paths', to_jsonb(v_attachment_paths),
      'students', v_students,
      'pending', v_pending,
      'attendance_detached', v_detached,
      'by_type', v_by_type,
      'by_status', v_by_status
    );

    perform presisi7_private.write_audit(
      v_uid,
      'attendance_request.delete_range',
      'attendance_requests',
      null,
      null,
      v_deleted - 'attachment_paths',
      v_reason,
      v_correlation_id
    );
  exception
    when others then
      delete from presisi7_private.idempotency_keys where key = v_key;
      return presisi7_private.response(
        false,
        'DELETE_FAILED',
        'Hapus riwayat pengajuan gagal dan dibatalkan. ' || sqlerrm,
        jsonb_build_object('start_date', p_start_date, 'end_date', p_end_date),
        v_correlation_id
      );
  end;

  v_stored := presisi7_private.response(
    true,
    'REQUEST_RANGE_DELETED',
    'Riwayat pengajuan pada rentang tanggal berhasil dihapus.',
    v_deleted || jsonb_build_object('replayed', false),
    v_correlation_id
  );

  perform presisi7_private.finish_idempotent(v_key, v_stored);
  return v_stored;
end;
$$;

revoke all on function public.rpc_delete_attendance_requests_range(date, date, text, text, uuid, text, text, uuid) from public, anon;
grant execute on function public.rpc_delete_attendance_requests_range(date, date, text, text, uuid, text, text, uuid) to authenticated;
