-- Presisi7 | Fase 2 | Migration 0013
-- Covers foreign keys that RLS helpers, the RPC layer, and reporting queries
-- actually traverse, plus read-only RPCs for device and QR metadata. Raw token
-- and device secret hashes are never exposed by these RPCs.

create index if not exists attendance_request_idx
  on public.attendance (attendance_request_id)
  where attendance_request_id is not null;

create index if not exists attendance_class_year_idx
  on public.attendance (class_id, academic_year_id);

create index if not exists attendance_events_student_recorded_idx
  on public.attendance_events (student_id, recorded_at desc);

create index if not exists attendance_events_attendance_student_idx
  on public.attendance_events (attendance_id, student_id);

create index if not exists attendance_events_actor_idx
  on public.attendance_events (actor_id)
  where actor_id is not null;

create index if not exists attendance_events_device_idx
  on public.attendance_events (device_id)
  where device_id is not null;

create index if not exists attendance_requests_submitted_by_idx
  on public.attendance_requests (submitted_by)
  where submitted_by is not null;

create index if not exists attendance_requests_reviewed_by_idx
  on public.attendance_requests (reviewed_by)
  where reviewed_by is not null;

create index if not exists classes_homeroom_teacher_idx
  on public.classes (homeroom_teacher_id)
  where homeroom_teacher_id is not null;

create index if not exists devices_revoked_by_idx
  on public.devices (revoked_by)
  where revoked_by is not null;

create index if not exists qr_tokens_issued_by_idx
  on public.qr_tokens (issued_by)
  where issued_by is not null;

create index if not exists qr_tokens_revoked_by_idx
  on public.qr_tokens (revoked_by)
  where revoked_by is not null;

create index if not exists school_calendar_created_by_idx
  on public.school_calendar (created_by)
  where created_by is not null;

create index if not exists school_calendar_schedule_idx
  on public.school_calendar (schedule_id)
  where schedule_id is not null;

create index if not exists student_enrollments_class_year_idx
  on public.student_enrollments (class_id, academic_year_id, effective_from, effective_to);

create index if not exists device_pairings_created_by_idx
  on presisi7_private.device_pairings (created_by);

create index if not exists device_pairings_consumed_device_idx
  on presisi7_private.device_pairings (consumed_device_id)
  where consumed_device_id is not null;

-- ---------------------------------------------------------------------------
-- Read-only device listing (admin and TU; secret hash never returned)
-- ---------------------------------------------------------------------------

create or replace function public.rpc_list_devices(
  p_include_revoked boolean default false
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
  v_rows jsonb := '[]'::jsonb;
begin
  if v_uid is null then
    return presisi7_private.response(false, 'UNAUTHENTICATED', 'Sesi tidak valid.', '{}'::jsonb, v_correlation_id);
  end if;

  v_role := public.get_my_role();
  if v_role is null or v_role not in ('admin', 'petugas_tu') then
    return presisi7_private.response(false, 'FORBIDDEN', 'Anda tidak berwenang melihat daftar perangkat.', '{}'::jsonb, v_correlation_id);
  end if;

  select coalesce(jsonb_agg(to_jsonb(d) order by d.name), '[]'::jsonb)
    into v_rows
  from (
    select
      dev.id,
      dev.name,
      dev.location,
      dev.is_active,
      to_char(dev.paired_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') as paired_at,
      to_char(dev.last_seen_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') as last_seen_at,
      to_char(dev.revoked_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') as revoked_at
    from public.devices dev
    where coalesce(p_include_revoked, false)
       or (dev.is_active = true and dev.revoked_at is null)
  ) d;

  return presisi7_private.response(
    true,
    'DEVICES_LISTED',
    'Daftar perangkat berhasil diambil.',
    jsonb_build_object('devices', v_rows, 'total', jsonb_array_length(v_rows)),
    v_correlation_id
  );
end;
$$;

revoke all on function public.rpc_list_devices(boolean) from public, anon;
grant execute on function public.rpc_list_devices(boolean) to authenticated;

-- ---------------------------------------------------------------------------
-- Read-only QR metadata listing (admin and TU; hash never returned)
-- ---------------------------------------------------------------------------

create or replace function public.rpc_list_qr_tokens(
  p_student_id uuid default null,
  p_status text default 'all',
  p_limit integer default 100,
  p_offset integer default 0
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
  v_limit integer := coalesce(p_limit, 100);
  v_offset integer := coalesce(p_offset, 0);
  v_rows jsonb := '[]'::jsonb;
  v_total bigint := 0;
begin
  if v_uid is null then
    return presisi7_private.response(false, 'UNAUTHENTICATED', 'Sesi tidak valid.', '{}'::jsonb, v_correlation_id);
  end if;

  v_role := public.get_my_role();
  if v_role is null or v_role not in ('admin', 'petugas_tu') then
    return presisi7_private.response(false, 'FORBIDDEN', 'Anda tidak berwenang melihat daftar token QR.', '{}'::jsonb, v_correlation_id);
  end if;

  if v_status not in ('all', 'active', 'revoked') then
    return presisi7_private.response(false, 'VALIDATION_ERROR', 'Status token tidak valid.', '{}'::jsonb, v_correlation_id);
  end if;

  if v_limit < 1 or v_limit > 500 or v_offset < 0 then
    return presisi7_private.response(false, 'VALIDATION_ERROR', 'Limit 1-500 dan offset tidak boleh negatif.', '{}'::jsonb, v_correlation_id);
  end if;

  select count(*)
    into v_total
  from public.qr_tokens t
  where (p_student_id is null or t.student_id = p_student_id)
    and (
      v_status = 'all'
      or (v_status = 'active' and t.revoked_at is null)
      or (v_status = 'revoked' and t.revoked_at is not null)
    );

  select coalesce(jsonb_agg(to_jsonb(t) order by t.issued_at desc), '[]'::jsonb)
    into v_rows
  from (
    select
      tok.id as token_id,
      tok.student_id,
      s.full_name as student_name,
      presisi7_private.mask_nis(s.nis, v_role) as nis,
      to_char(tok.issued_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') as issued_at,
      to_char(tok.revoked_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') as revoked_at,
      tok.revoke_reason
    from public.qr_tokens tok
    join public.students s on s.id = tok.student_id
    where (p_student_id is null or tok.student_id = p_student_id)
      and (
        v_status = 'all'
        or (v_status = 'active' and tok.revoked_at is null)
        or (v_status = 'revoked' and tok.revoked_at is not null)
      )
    order by tok.issued_at desc
    limit v_limit
    offset v_offset
  ) t;

  return presisi7_private.response(
    true,
    'QR_TOKENS_LISTED',
    'Daftar token QR berhasil diambil.',
    jsonb_build_object(
      'tokens', v_rows,
      'total', v_total,
      'limit', v_limit,
      'offset', v_offset
    ),
    v_correlation_id
  );
end;
$$;

revoke all on function public.rpc_list_qr_tokens(uuid, text, integer, integer) from public, anon;
grant execute on function public.rpc_list_qr_tokens(uuid, text, integer, integer) to authenticated;
