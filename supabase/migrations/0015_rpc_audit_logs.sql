-- Presisi7 | Fase 2 | Migration 0015
-- Read-only audit trail RPC. The table itself has no SELECT grant, so the RPC
-- is the only path and applies the role subset before returning any row.

create or replace function public.rpc_list_audit_logs(
  p_start_date date default null,
  p_end_date date default null,
  p_action text default null,
  p_actor_id uuid default null,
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
  v_limit integer := coalesce(p_limit, 100);
  v_offset integer := coalesce(p_offset, 0);
  v_rows jsonb := '[]'::jsonb;
  v_total bigint := 0;
  v_start timestamptz;
  v_end timestamptz;
begin
  if v_uid is null then
    return presisi7_private.response(false, 'UNAUTHENTICATED', 'Sesi tidak valid.', '{}'::jsonb, v_correlation_id);
  end if;

  v_role := public.get_my_role();
  if v_role is null or v_role not in ('admin', 'petugas_tu') then
    return presisi7_private.response(false, 'FORBIDDEN', 'Anda tidak berwenang melihat audit log.', '{}'::jsonb, v_correlation_id);
  end if;

  if (p_start_date is null) <> (p_end_date is null) then
    return presisi7_private.response(false, 'VALIDATION_ERROR', 'Rentang tanggal harus diisi keduanya.', '{}'::jsonb, v_correlation_id);
  end if;

  if p_start_date is not null then
    if p_end_date < p_start_date then
      return presisi7_private.response(false, 'VALIDATION_ERROR', 'Rentang tanggal tidak valid.', '{}'::jsonb, v_correlation_id);
    end if;
    if p_end_date - p_start_date > 366 then
      return presisi7_private.response(false, 'VALIDATION_ERROR', 'Rentang maksimal 366 hari.', '{}'::jsonb, v_correlation_id);
    end if;
    v_start := p_start_date::timestamp at time zone 'Asia/Jakarta';
    v_end := (p_end_date + 1)::timestamp at time zone 'Asia/Jakarta';
  end if;

  if v_limit < 1 or v_limit > 200 or v_offset < 0 then
    return presisi7_private.response(false, 'VALIDATION_ERROR', 'Limit 1-200 dan offset tidak boleh negatif.', '{}'::jsonb, v_correlation_id);
  end if;

  select count(*)
    into v_total
  from public.audit_logs a
  where (v_start is null or (a.created_at >= v_start and a.created_at < v_end))
    and (p_action is null or a.action = p_action)
    and (p_actor_id is null or a.actor_id = p_actor_id)
    and (
      v_role = 'admin'
      or (
        a.table_name in ('attendance', 'attendance_requests', 'qr_tokens')
        and (
          a.action like 'attendance.%'
          or a.action like 'attendance_request.%'
          or a.action in ('qr_token.issue', 'qr_token.revoke')
        )
      )
    );

  select coalesce(jsonb_agg(to_jsonb(a) order by a.created_at desc), '[]'::jsonb)
    into v_rows
  from (
    select
      log.id,
      log.actor_id,
      actor.full_name as actor_name,
      log.actor_role_snapshot,
      log.action,
      log.table_name,
      log.record_id,
      log.old_data,
      log.new_data,
      log.reason,
      log.correlation_id,
      to_char(log.created_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') as created_at
    from public.audit_logs log
    left join public.profiles actor on actor.id = log.actor_id
    where (v_start is null or (log.created_at >= v_start and log.created_at < v_end))
      and (p_action is null or log.action = p_action)
      and (p_actor_id is null or log.actor_id = p_actor_id)
      and (
        v_role = 'admin'
        or (
          log.table_name in ('attendance', 'attendance_requests', 'qr_tokens')
          and (
            log.action like 'attendance.%'
            or log.action like 'attendance_request.%'
            or log.action in ('qr_token.issue', 'qr_token.revoke')
          )
        )
      )
    order by log.created_at desc
    limit v_limit
    offset v_offset
  ) a;

  return presisi7_private.response(
    true,
    'AUDIT_LOGS_LISTED',
    'Audit log berhasil diambil.',
    jsonb_build_object(
      'logs', v_rows,
      'total', v_total,
      'limit', v_limit,
      'offset', v_offset
    ),
    v_correlation_id
  );
end;
$$;

revoke all on function public.rpc_list_audit_logs(date, date, text, uuid, integer, integer) from public, anon;
grant execute on function public.rpc_list_audit_logs(date, date, text, uuid, integer, integer) to authenticated;
