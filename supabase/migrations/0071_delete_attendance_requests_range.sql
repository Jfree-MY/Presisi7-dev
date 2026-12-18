-- Presisi7 | Migration 0071
-- Hapus riwayat pengajuan izin/sakit berdasarkan rentang tanggal.
--
-- Rentang dihitung dari tanggal izin/sakit: pengajuan dihapus bila rentang
-- tanggalnya bersinggungan dengan p_start_date..p_end_date. Catatan kehadiran
-- tidak dihapus; tautan attendance_request_id dilepas agar FK tetap valid.
-- Lampiran dikembalikan sebagai attachment_paths untuk dibersihkan dari
-- bucket leave-attachments oleh klien setelah RPC berhasil.

create or replace function public.rpc_request_delete_impact(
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

  select
    count(*),
    count(r.attachment_path),
    count(distinct r.student_id),
    count(*) filter (where r.status = 'pending')
  into v_requests, v_attachments, v_students, v_pending
  from public.attendance_requests r
  where r.end_date >= p_start_date
    and r.start_date <= p_end_date;

  select coalesce(jsonb_object_agg(t.request_type, t.total), '{}'::jsonb)
    into v_by_type
  from (
    select r.request_type::text as request_type, count(*)::integer as total
    from public.attendance_requests r
    where r.end_date >= p_start_date
      and r.start_date <= p_end_date
    group by r.request_type
  ) t;

  select coalesce(jsonb_object_agg(t.status, t.total), '{}'::jsonb)
    into v_by_status
  from (
    select r.status::text as status, count(*)::integer as total
    from public.attendance_requests r
    where r.end_date >= p_start_date
      and r.start_date <= p_end_date
    group by r.status
  ) t;

  return presisi7_private.response(
    true,
    'REQUEST_DELETE_IMPACT',
    'Dampak penghapusan riwayat pengajuan dihitung.',
    jsonb_build_object(
      'start_date', p_start_date,
      'end_date', p_end_date,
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

revoke all on function public.rpc_request_delete_impact(date, date) from public, anon;
grant execute on function public.rpc_request_delete_impact(date, date) to authenticated;

create or replace function public.rpc_delete_attendance_requests_range(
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
    and r.start_date <= p_end_date;

  select coalesce(jsonb_object_agg(t.request_type, t.total), '{}'::jsonb)
    into v_by_type
  from (
    select r.request_type::text as request_type, count(*)::integer as total
    from public.attendance_requests r
    where r.end_date >= p_start_date
      and r.start_date <= p_end_date
    group by r.request_type
  ) t;

  select coalesce(jsonb_object_agg(t.status, t.total), '{}'::jsonb)
    into v_by_status
  from (
    select r.status::text as status, count(*)::integer as total
    from public.attendance_requests r
    where r.end_date >= p_start_date
      and r.start_date <= p_end_date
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
    );
    get diagnostics v_detached = row_count;

    delete from public.attendance_requests r
    where r.end_date >= p_start_date
      and r.start_date <= p_end_date;
    get diagnostics v_requests = row_count;

    v_deleted := jsonb_build_object(
      'start_date', p_start_date,
      'end_date', p_end_date,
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

revoke all on function public.rpc_delete_attendance_requests_range(date, date, text, text, uuid) from public, anon;
grant execute on function public.rpc_delete_attendance_requests_range(date, date, text, text, uuid) to authenticated;

-- Lampiran hanya dapat dihapus Admin agar file yatim tidak tertinggal setelah
-- baris pengajuan dihapus.
drop policy if exists "leave_attachments_delete_admin" on storage.objects;
create policy "leave_attachments_delete_admin"
on storage.objects
for delete
to authenticated
using (
  bucket_id = 'leave-attachments'
  and public.is_admin()
);
