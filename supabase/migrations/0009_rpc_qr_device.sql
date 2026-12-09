-- Presisi7 | Fase 2 | Migration 0009
-- QR token lifecycle and device pairing/rotation RPCs. Raw secrets are only
-- returned in the first successful response and are never persisted or audited.

create or replace function presisi7_private.issue_qr_token_internal(
  p_student_id uuid,
  p_actor_id uuid,
  p_correlation_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, extensions
as $$
declare
  v_student public.students%rowtype;
  v_raw text;
  v_hash text;
  v_token public.qr_tokens%rowtype;
begin
  select s.* into v_student from public.students s where s.id = p_student_id;

  if not found or v_student.is_active = false then
    return jsonb_build_object(
      'success', false,
      'code', 'NOT_FOUND',
      'message', 'Siswa tidak ditemukan atau tidak aktif.'
    );
  end if;

  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('qr:' || p_student_id::text, 0)
  );

  v_raw := encode(extensions.gen_random_bytes(32), 'hex');
  v_hash := encode(extensions.digest(v_raw, 'sha256'), 'hex');

  update public.qr_tokens
  set revoked_at = clock_timestamp(),
      revoked_by = p_actor_id,
      revoke_reason = 'Diganti dengan token baru'
  where student_id = p_student_id
    and revoked_at is null;

  insert into public.qr_tokens (student_id, token_hash, issued_by)
  values (p_student_id, v_hash, p_actor_id)
  returning * into v_token;

  perform presisi7_private.write_audit(
    p_actor_id,
    'qr_token.issue',
    'qr_tokens',
    v_token.id,
    null,
    jsonb_build_object(
      'token_id', v_token.id,
      'student_id', v_token.student_id,
      'issued_at', v_token.issued_at
    ),
    null,
    p_correlation_id
  );

  return jsonb_build_object(
    'success', true,
    'code', 'QR_TOKEN_ISSUED',
    'message', 'Token QR berhasil diterbitkan.',
    'token_id', v_token.id,
    'student_id', v_token.student_id,
    'student_name', v_student.full_name,
    'nis', v_student.nis,
    'issued_at', to_char(v_token.issued_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
    'raw_token', v_raw
  );
end;
$$;

revoke all on function presisi7_private.issue_qr_token_internal(uuid, uuid, uuid) from public, anon, authenticated;

create or replace function public.rpc_issue_qr_token(
  p_student_id uuid,
  p_idempotency_key uuid default gen_random_uuid()
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, extensions
as $$
declare
  v_uid uuid := (select auth.uid());
  v_role public.app_role;
  v_correlation_id uuid := gen_random_uuid();
  v_internal jsonb;
  v_fingerprint text;
  v_idem jsonb;
  v_response jsonb;
  v_stored jsonb;
begin
  if v_uid is null then
    return presisi7_private.response(false, 'UNAUTHENTICATED', 'Sesi tidak valid.', '{}'::jsonb, v_correlation_id);
  end if;

  v_role := public.get_my_role();
  if v_role is null or v_role not in ('admin', 'petugas_tu') then
    return presisi7_private.response(false, 'FORBIDDEN', 'Hanya admin/TU yang dapat menerbitkan token QR.', '{}'::jsonb, v_correlation_id);
  end if;

  if p_student_id is null then
    return presisi7_private.response(false, 'VALIDATION_ERROR', 'Siswa wajib dipilih.', '{}'::jsonb, v_correlation_id);
  end if;

  v_fingerprint := presisi7_private.fingerprint(array['issue_qr_token', p_student_id::text]);
  v_idem := presisi7_private.check_idempotent(p_idempotency_key, 'issue_qr_token', v_fingerprint);

  if v_idem is not null then
    if v_idem->>'status' = 'conflict' then
      return presisi7_private.response(false, 'IDEMPOTENCY_CONFLICT', 'Idempotency key sudah dipakai untuk permintaan berbeda.', '{}'::jsonb, v_correlation_id);
    end if;
    if v_idem->'response' is null then
      return presisi7_private.response(false, 'CONFLICT', 'Permintaan dengan idempotency key ini masih diproses.', '{}'::jsonb, v_correlation_id);
    end if;
    v_response := v_idem->'response';
    return jsonb_set(v_response, '{data}',
      coalesce(v_response->'data', '{}'::jsonb) || jsonb_build_object('replayed', true, 'raw_token_shown_once', true), true);
  end if;

  v_idem := presisi7_private.claim_idempotent(p_idempotency_key, 'issue_qr_token', v_fingerprint);
  if v_idem->>'status' = 'conflict' then
    return presisi7_private.response(false, 'IDEMPOTENCY_CONFLICT', 'Idempotency key sudah dipakai untuk permintaan berbeda.', '{}'::jsonb, v_correlation_id);
  end if;
  if v_idem->>'status' = 'replay' then
    if v_idem->'response' is null then
      return presisi7_private.response(false, 'CONFLICT', 'Permintaan dengan idempotency key ini masih diproses.', '{}'::jsonb, v_correlation_id);
    end if;
    v_response := v_idem->'response';
    return jsonb_set(v_response, '{data}',
      coalesce(v_response->'data', '{}'::jsonb) || jsonb_build_object('replayed', true, 'raw_token_shown_once', true), true);
  end if;

  v_internal := presisi7_private.issue_qr_token_internal(p_student_id, v_uid, v_correlation_id);

  if not coalesce((v_internal->>'success')::boolean, false) then
    delete from presisi7_private.idempotency_keys where key = p_idempotency_key;
    return presisi7_private.response(
      false,
      coalesce(v_internal->>'code', 'INTERNAL_ERROR'),
      coalesce(v_internal->>'message', 'Token QR gagal diterbitkan.'),
      '{}'::jsonb,
      v_correlation_id
    );
  end if;

  v_stored := presisi7_private.response(
    true,
    'QR_TOKEN_ISSUED',
    'Token QR berhasil diterbitkan. Raw token hanya ditampilkan sekali.',
    jsonb_build_object(
      'token_id', v_internal->'token_id',
      'student_id', v_internal->'student_id',
      'student_name', v_internal->'student_name',
      'nis', presisi7_private.mask_nis(v_internal->>'nis', v_role),
      'issued_at', v_internal->'issued_at',
      'raw_token_shown_once', true,
      'replayed', false
    ),
    v_correlation_id
  );

  perform presisi7_private.finish_idempotent(p_idempotency_key, v_stored);

  return jsonb_set(
    v_stored,
    '{data}',
    (v_stored->'data') || jsonb_build_object('raw_token', v_internal->'raw_token'),
    true
  );
end;
$$;

revoke all on function public.rpc_issue_qr_token(uuid, uuid) from public, anon;
grant execute on function public.rpc_issue_qr_token(uuid, uuid) to authenticated;

create or replace function public.rpc_bulk_issue_qr_tokens(
  p_student_ids uuid[] default null,
  p_mode text default 'missing_only',
  p_idempotency_key uuid default gen_random_uuid()
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, extensions
as $$
declare
  v_uid uuid := (select auth.uid());
  v_role public.app_role;
  v_correlation_id uuid := gen_random_uuid();
  v_mode text := lower(coalesce(nullif(trim(p_mode), ''), 'missing_only'));
  v_student record;
  v_internal jsonb;
  v_issued jsonb := '[]'::jsonb;
  v_failed jsonb := '[]'::jsonb;
  v_stored_issued jsonb;
  v_target_count integer := 0;
  v_fingerprint text;
  v_idem jsonb;
  v_response jsonb;
  v_stored jsonb;
begin
  if v_uid is null then
    return presisi7_private.response(false, 'UNAUTHENTICATED', 'Sesi tidak valid.', '{}'::jsonb, v_correlation_id);
  end if;

  v_role := public.get_my_role();
  if v_role is null or v_role not in ('admin', 'petugas_tu') then
    return presisi7_private.response(false, 'FORBIDDEN', 'Hanya admin/TU yang dapat menerbitkan token QR.', '{}'::jsonb, v_correlation_id);
  end if;

  if v_mode not in ('missing_only','reissue_all') then
    return presisi7_private.response(false, 'VALIDATION_ERROR', 'Mode bulk tidak valid.', '{}'::jsonb, v_correlation_id);
  end if;

  v_fingerprint := presisi7_private.fingerprint(
    array[
      'bulk_issue_qr_tokens',
      v_mode,
      coalesce(array_to_string(array(select unnest(p_student_ids) order by 1), ','), '*')
    ]
  );

  v_idem := presisi7_private.check_idempotent(p_idempotency_key, 'bulk_issue_qr_tokens', v_fingerprint);
  if v_idem is not null then
    if v_idem->>'status' = 'conflict' then
      return presisi7_private.response(false, 'IDEMPOTENCY_CONFLICT', 'Idempotency key sudah dipakai untuk permintaan berbeda.', '{}'::jsonb, v_correlation_id);
    end if;
    if v_idem->'response' is null then
      return presisi7_private.response(false, 'CONFLICT', 'Permintaan dengan idempotency key ini masih diproses.', '{}'::jsonb, v_correlation_id);
    end if;
    v_response := v_idem->'response';
    return jsonb_set(v_response, '{data}',
      coalesce(v_response->'data', '{}'::jsonb) || jsonb_build_object('replayed', true, 'raw_tokens_shown_once', true), true);
  end if;

  select count(*) into v_target_count
  from public.students s
  where s.is_active = true
    and (p_student_ids is null or s.id = any(p_student_ids))
    and (
      v_mode = 'reissue_all'
      or not exists (
        select 1 from public.qr_tokens t
        where t.student_id = s.id and t.revoked_at is null
      )
    );

  if v_target_count > 1000 then
    return presisi7_private.response(false, 'VALIDATION_ERROR', 'Maksimal 1000 siswa per batch.', '{}'::jsonb, v_correlation_id);
  end if;

  v_idem := presisi7_private.claim_idempotent(p_idempotency_key, 'bulk_issue_qr_tokens', v_fingerprint);
  if v_idem->>'status' = 'conflict' then
    return presisi7_private.response(false, 'IDEMPOTENCY_CONFLICT', 'Idempotency key sudah dipakai untuk permintaan berbeda.', '{}'::jsonb, v_correlation_id);
  end if;
  if v_idem->>'status' = 'replay' then
    if v_idem->'response' is null then
      return presisi7_private.response(false, 'CONFLICT', 'Permintaan dengan idempotency key ini masih diproses.', '{}'::jsonb, v_correlation_id);
    end if;
    v_response := v_idem->'response';
    return jsonb_set(v_response, '{data}',
      coalesce(v_response->'data', '{}'::jsonb) || jsonb_build_object('replayed', true, 'raw_tokens_shown_once', true), true);
  end if;

  if p_student_ids is not null then
    for v_student in
      select s.id, s.full_name, s.nis
      from public.students s
      where s.id = any(p_student_ids)
      order by s.nis
    loop
      v_internal := presisi7_private.issue_qr_token_internal(v_student.id, v_uid, v_correlation_id);

      if coalesce((v_internal->>'success')::boolean, false) then
        v_issued := v_issued || jsonb_build_array(jsonb_build_object(
          'student_id', v_internal->'student_id',
          'student_name', v_internal->'student_name',
          'nis', presisi7_private.mask_nis(v_internal->>'nis', v_role),
          'token_id', v_internal->'token_id',
          'issued_at', v_internal->'issued_at',
          'raw_token', v_internal->'raw_token'
        ));
      else
        v_failed := v_failed || jsonb_build_array(jsonb_build_object(
          'student_id', v_student.id,
          'student_name', v_student.full_name,
          'nis', presisi7_private.mask_nis(v_student.nis, v_role),
          'reason', coalesce(v_internal->>'message', 'Gagal menerbitkan token')
        ));
      end if;
    end loop;
  else
    for v_student in
      select s.id, s.full_name, s.nis
      from public.students s
      where s.is_active = true
        and (
          v_mode = 'reissue_all'
          or not exists (
            select 1 from public.qr_tokens t
            where t.student_id = s.id and t.revoked_at is null
          )
        )
      order by s.nis
    loop
      v_internal := presisi7_private.issue_qr_token_internal(v_student.id, v_uid, v_correlation_id);

      if coalesce((v_internal->>'success')::boolean, false) then
        v_issued := v_issued || jsonb_build_array(jsonb_build_object(
          'student_id', v_internal->'student_id',
          'student_name', v_internal->'student_name',
          'nis', presisi7_private.mask_nis(v_internal->>'nis', v_role),
          'token_id', v_internal->'token_id',
          'issued_at', v_internal->'issued_at',
          'raw_token', v_internal->'raw_token'
        ));
      else
        v_failed := v_failed || jsonb_build_array(jsonb_build_object(
          'student_id', v_student.id,
          'student_name', v_student.full_name,
          'nis', presisi7_private.mask_nis(v_student.nis, v_role),
          'reason', coalesce(v_internal->>'message', 'Gagal menerbitkan token')
        ));
      end if;
    end loop;
  end if;

  select coalesce(jsonb_agg(e.value - 'raw_token'), '[]'::jsonb)
    into v_stored_issued
  from jsonb_array_elements(v_issued) as e(value);

  v_stored := presisi7_private.response(
    true,
    'QR_TOKENS_ISSUED',
    'Batch token QR diproses. Raw token hanya ditampilkan sekali.',
    jsonb_build_object(
      'issued', v_stored_issued,
      'failed', v_failed,
      'issued_count', jsonb_array_length(v_issued),
      'failed_count', jsonb_array_length(v_failed),
      'raw_tokens_shown_once', true,
      'replayed', false
    ),
    v_correlation_id
  );

  perform presisi7_private.finish_idempotent(p_idempotency_key, v_stored);

  return jsonb_set(v_stored, '{data}',
    (v_stored->'data') || jsonb_build_object('issued', v_issued), true);
end;
$$;

revoke all on function public.rpc_bulk_issue_qr_tokens(uuid[], text, uuid) from public, anon;
grant execute on function public.rpc_bulk_issue_qr_tokens(uuid[], text, uuid) to authenticated;

create or replace function public.rpc_revoke_qr_token(
  p_token_id uuid,
  p_reason text,
  p_idempotency_key uuid default gen_random_uuid()
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, extensions
as $$
declare
  v_uid uuid := (select auth.uid());
  v_role public.app_role;
  v_correlation_id uuid := gen_random_uuid();
  v_token public.qr_tokens%rowtype;
  v_fingerprint text;
  v_idem jsonb;
  v_response jsonb;
begin
  if v_uid is null then
    return presisi7_private.response(false, 'UNAUTHENTICATED', 'Sesi tidak valid.', '{}'::jsonb, v_correlation_id);
  end if;

  v_role := public.get_my_role();
  if v_role is null or v_role not in ('admin', 'petugas_tu') then
    return presisi7_private.response(false, 'FORBIDDEN', 'Hanya admin/TU yang dapat mencabut token QR.', '{}'::jsonb, v_correlation_id);
  end if;

  if p_token_id is null or p_reason is null or char_length(trim(p_reason)) < 5 then
    return presisi7_private.response(false, 'VALIDATION_ERROR', 'Token dan alasan minimal 5 karakter wajib diisi.', '{}'::jsonb, v_correlation_id);
  end if;

  v_fingerprint := presisi7_private.fingerprint(array['revoke_qr_token', p_token_id::text, trim(p_reason)]);
  v_idem := presisi7_private.check_idempotent(p_idempotency_key, 'revoke_qr_token', v_fingerprint);
  if v_idem is not null then
    if v_idem->>'status' = 'conflict' then
      return presisi7_private.response(false, 'IDEMPOTENCY_CONFLICT', 'Idempotency key sudah dipakai untuk permintaan berbeda.', '{}'::jsonb, v_correlation_id);
    end if;
    if v_idem->'response' is null then
      return presisi7_private.response(false, 'CONFLICT', 'Permintaan dengan idempotency key ini masih diproses.', '{}'::jsonb, v_correlation_id);
    end if;
    v_response := v_idem->'response';
    return jsonb_set(v_response, '{data}',
      coalesce(v_response->'data', '{}'::jsonb) || jsonb_build_object('replayed', true), true);
  end if;

  select t.* into v_token
  from public.qr_tokens t
  where t.id = p_token_id
  for update;

  if not found then
    return presisi7_private.response(false, 'NOT_FOUND', 'Token QR tidak ditemukan.', '{}'::jsonb, v_correlation_id);
  end if;

  if v_token.revoked_at is not null then
    return presisi7_private.response(false, 'CONFLICT', 'Token QR sudah dicabut.', '{}'::jsonb, v_correlation_id);
  end if;

  v_idem := presisi7_private.claim_idempotent(p_idempotency_key, 'revoke_qr_token', v_fingerprint);
  if v_idem->>'status' = 'conflict' then
    return presisi7_private.response(false, 'IDEMPOTENCY_CONFLICT', 'Idempotency key sudah dipakai untuk permintaan berbeda.', '{}'::jsonb, v_correlation_id);
  end if;
  if v_idem->>'status' = 'replay' then
    if v_idem->'response' is null then
      return presisi7_private.response(false, 'CONFLICT', 'Permintaan dengan idempotency key ini masih diproses.', '{}'::jsonb, v_correlation_id);
    end if;
    v_response := v_idem->'response';
    return jsonb_set(v_response, '{data}',
      coalesce(v_response->'data', '{}'::jsonb) || jsonb_build_object('replayed', true), true);
  end if;

  update public.qr_tokens
  set revoked_at = clock_timestamp(),
      revoked_by = v_uid,
      revoke_reason = trim(p_reason)
  where id = v_token.id
  returning * into v_token;

  perform presisi7_private.write_audit(
    v_uid,
    'qr_token.revoke',
    'qr_tokens',
    v_token.id,
    jsonb_build_object('revoked_at', null),
    jsonb_build_object('token_id', v_token.id, 'student_id', v_token.student_id, 'revoked_at', v_token.revoked_at),
    trim(p_reason),
    v_correlation_id
  );

  v_response := presisi7_private.response(
    true,
    'QR_TOKEN_REVOKED',
    'Token QR berhasil dicabut.',
    jsonb_build_object(
      'token_id', v_token.id,
      'student_id', v_token.student_id,
      'revoked_at', to_char(v_token.revoked_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
      'replayed', false
    ),
    v_correlation_id
  );

  perform presisi7_private.finish_idempotent(p_idempotency_key, v_response);

  return v_response;
end;
$$;

revoke all on function public.rpc_revoke_qr_token(uuid, text, uuid) from public, anon;
grant execute on function public.rpc_revoke_qr_token(uuid, text, uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- Device pairing
-- ---------------------------------------------------------------------------

create or replace function public.rpc_create_device_pairing(
  p_name text,
  p_location text default null,
  p_ttl_minutes integer default 15,
  p_idempotency_key uuid default gen_random_uuid()
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, extensions
as $$
declare
  v_uid uuid := (select auth.uid());
  v_role public.app_role;
  v_correlation_id uuid := gen_random_uuid();
  v_raw_code text;
  v_pairing presisi7_private.device_pairings%rowtype;
  v_fingerprint text;
  v_idem jsonb;
  v_stored jsonb;
begin
  if v_uid is null then
    return presisi7_private.response(false, 'UNAUTHENTICATED', 'Sesi tidak valid.', '{}'::jsonb, v_correlation_id);
  end if;

  v_role := public.get_my_role();
  if v_role is null or v_role <> 'admin' then
    return presisi7_private.response(false, 'FORBIDDEN', 'Hanya admin yang dapat membuat pairing perangkat.', '{}'::jsonb, v_correlation_id);
  end if;

  if p_name is null or char_length(trim(p_name)) < 2 or char_length(trim(p_name)) > 100 then
    return presisi7_private.response(false, 'VALIDATION_ERROR', 'Nama perangkat harus 2-100 karakter.', '{}'::jsonb, v_correlation_id);
  end if;

  if p_ttl_minutes is null or p_ttl_minutes < 5 or p_ttl_minutes > 60 then
    return presisi7_private.response(false, 'VALIDATION_ERROR', 'Masa berlaku pairing harus 5-60 menit.', '{}'::jsonb, v_correlation_id);
  end if;

  v_fingerprint := presisi7_private.fingerprint(
    array['create_device_pairing', trim(p_name), p_location, p_ttl_minutes::text]
  );

  v_idem := presisi7_private.check_idempotent(p_idempotency_key, 'create_device_pairing', v_fingerprint);
  if v_idem is not null then
    if v_idem->>'status' = 'conflict' then
      return presisi7_private.response(false, 'IDEMPOTENCY_CONFLICT', 'Idempotency key sudah dipakai untuk permintaan berbeda.', '{}'::jsonb, v_correlation_id);
    end if;
    if v_idem->'response' is null then
      return presisi7_private.response(false, 'CONFLICT', 'Permintaan dengan idempotency key ini masih diproses.', '{}'::jsonb, v_correlation_id);
    end if;
    return jsonb_set(v_idem->'response', '{data}',
      coalesce(v_idem->'response'->'data', '{}'::jsonb) || jsonb_build_object('code_shown_once', true, 'replayed', true), true);
  end if;

  v_idem := presisi7_private.claim_idempotent(p_idempotency_key, 'create_device_pairing', v_fingerprint);
  if v_idem->>'status' = 'conflict' then
    return presisi7_private.response(false, 'IDEMPOTENCY_CONFLICT', 'Idempotency key sudah dipakai untuk permintaan berbeda.', '{}'::jsonb, v_correlation_id);
  end if;
  if v_idem->>'status' = 'replay' then
    if v_idem->'response' is null then
      return presisi7_private.response(false, 'CONFLICT', 'Permintaan dengan idempotency key ini masih diproses.', '{}'::jsonb, v_correlation_id);
    end if;
    return jsonb_set(v_idem->'response', '{data}',
      coalesce(v_idem->'response'->'data', '{}'::jsonb) || jsonb_build_object('code_shown_once', true, 'replayed', true), true);
  end if;

  v_raw_code := encode(extensions.gen_random_bytes(8), 'hex');

  insert into presisi7_private.device_pairings (
    code_hash,
    device_name,
    location,
    created_by,
    expires_at
  )
  values (
    encode(extensions.digest(v_raw_code, 'sha256'), 'hex'),
    trim(p_name),
    nullif(trim(p_location), ''),
    v_uid,
    clock_timestamp() + make_interval(mins => p_ttl_minutes)
  )
  returning * into v_pairing;

  perform presisi7_private.write_audit(
    v_uid,
    'device.pairing_created',
    'devices',
    null,
    null,
    jsonb_build_object('pairing_id', v_pairing.id, 'device_name', v_pairing.device_name, 'expires_at', v_pairing.expires_at),
    null,
    v_correlation_id
  );

  v_stored := presisi7_private.response(
    true,
    'DEVICE_PAIRING_CREATED',
    'Kode pairing dibuat. Kode hanya ditampilkan sekali.',
    jsonb_build_object(
      'pairing_id', v_pairing.id,
      'device_name', v_pairing.device_name,
      'expires_at', to_char(v_pairing.expires_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
      'code_shown_once', true,
      'replayed', false
    ),
    v_correlation_id
  );

  perform presisi7_private.finish_idempotent(p_idempotency_key, v_stored);

  return jsonb_set(v_stored, '{data}',
    (v_stored->'data') || jsonb_build_object('pairing_code', v_raw_code), true);
end;
$$;

revoke all on function public.rpc_create_device_pairing(text, text, integer, uuid) from public, anon;
grant execute on function public.rpc_create_device_pairing(text, text, integer, uuid) to authenticated;

create or replace function public.rpc_redeem_device_pairing(
  p_pairing_code text,
  p_idempotency_key uuid default gen_random_uuid()
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, extensions
as $$
declare
  v_uid uuid := (select auth.uid());
  v_role public.app_role;
  v_correlation_id uuid := gen_random_uuid();
  v_pairing presisi7_private.device_pairings%rowtype;
  v_device public.devices%rowtype;
  v_raw_secret text;
  v_fingerprint text;
  v_idem jsonb;
  v_stored jsonb;
begin
  if v_uid is null then
    return presisi7_private.response(false, 'UNAUTHENTICATED', 'Sesi tidak valid.', '{}'::jsonb, v_correlation_id);
  end if;

  v_role := public.get_my_role();
  if v_role is null or v_role not in ('admin', 'petugas_tu', 'petugas_piket') then
    return presisi7_private.response(false, 'FORBIDDEN', 'Anda tidak berwenang melakukan pairing perangkat.', '{}'::jsonb, v_correlation_id);
  end if;

  if p_pairing_code is null or p_pairing_code !~* '^[a-f0-9]{16}$' then
    return presisi7_private.response(false, 'INVALID_PAIRING_CODE', 'Kode pairing tidak valid.', '{}'::jsonb, v_correlation_id);
  end if;

  if not presisi7_private.consume_rate_limit('pairing:' || v_uid::text, 10, 600) then
    return presisi7_private.response(false, 'RATE_LIMITED', 'Terlalu banyak percobaan pairing. Coba lagi nanti.', '{}'::jsonb, v_correlation_id);
  end if;

  v_fingerprint := presisi7_private.fingerprint(
    array['redeem_device_pairing', lower(trim(p_pairing_code))]
  );

  v_idem := presisi7_private.check_idempotent(p_idempotency_key, 'redeem_device_pairing', v_fingerprint);
  if v_idem is not null then
    if v_idem->>'status' = 'conflict' then
      return presisi7_private.response(false, 'IDEMPOTENCY_CONFLICT', 'Idempotency key sudah dipakai untuk permintaan berbeda.', '{}'::jsonb, v_correlation_id);
    end if;
    if v_idem->'response' is null then
      return presisi7_private.response(false, 'CONFLICT', 'Permintaan dengan idempotency key ini masih diproses.', '{}'::jsonb, v_correlation_id);
    end if;
    return jsonb_set(v_idem->'response', '{data}',
      coalesce(v_idem->'response'->'data', '{}'::jsonb) || jsonb_build_object('secret_shown_once', true, 'replayed', true), true);
  end if;

  select p.* into v_pairing
  from presisi7_private.device_pairings p
  where p.code_hash = encode(extensions.digest(lower(trim(p_pairing_code)), 'sha256'), 'hex')
    and p.consumed_at is null
    and p.expires_at > clock_timestamp()
  for update;

  if not found then
    return presisi7_private.response(false, 'INVALID_PAIRING_CODE', 'Kode pairing tidak valid atau sudah kedaluwarsa.', '{}'::jsonb, v_correlation_id);
  end if;

  v_idem := presisi7_private.claim_idempotent(p_idempotency_key, 'redeem_device_pairing', v_fingerprint);
  if v_idem->>'status' = 'conflict' then
    return presisi7_private.response(false, 'IDEMPOTENCY_CONFLICT', 'Idempotency key sudah dipakai untuk permintaan berbeda.', '{}'::jsonb, v_correlation_id);
  end if;
  if v_idem->>'status' = 'replay' then
    if v_idem->'response' is null then
      return presisi7_private.response(false, 'CONFLICT', 'Permintaan dengan idempotency key ini masih diproses.', '{}'::jsonb, v_correlation_id);
    end if;
    return jsonb_set(v_idem->'response', '{data}',
      coalesce(v_idem->'response'->'data', '{}'::jsonb) || jsonb_build_object('secret_shown_once', true, 'replayed', true), true);
  end if;

  v_raw_secret := encode(extensions.gen_random_bytes(32), 'hex');

  insert into public.devices (name, location, device_secret_hash)
  values (
    v_pairing.device_name,
    v_pairing.location,
    encode(extensions.digest(v_raw_secret, 'sha256'), 'hex')
  )
  returning * into v_device;

  update presisi7_private.device_pairings
  set consumed_at = clock_timestamp(),
      consumed_device_id = v_device.id
  where id = v_pairing.id;

  perform presisi7_private.write_audit(
    v_uid,
    'device.paired',
    'devices',
    v_device.id,
    null,
    jsonb_build_object('device_id', v_device.id, 'name', v_device.name, 'location', v_device.location),
    null,
    v_correlation_id
  );

  v_stored := presisi7_private.response(
    true,
    'DEVICE_PAIRED',
    'Perangkat berhasil dipasangkan. Secret hanya ditampilkan sekali.',
    jsonb_build_object(
      'device_id', v_device.id,
      'device_name', v_device.name,
      'paired_at', to_char(v_device.paired_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
      'secret_shown_once', true,
      'replayed', false
    ),
    v_correlation_id
  );

  perform presisi7_private.finish_idempotent(p_idempotency_key, v_stored);

  return jsonb_set(v_stored, '{data}',
    (v_stored->'data') || jsonb_build_object('device_secret', v_raw_secret), true);
end;
$$;

revoke all on function public.rpc_redeem_device_pairing(text, uuid) from public, anon;
grant execute on function public.rpc_redeem_device_pairing(text, uuid) to authenticated;

create or replace function public.rpc_revoke_device(
  p_device_id uuid,
  p_reason text,
  p_idempotency_key uuid default gen_random_uuid()
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, extensions
as $$
declare
  v_uid uuid := (select auth.uid());
  v_role public.app_role;
  v_correlation_id uuid := gen_random_uuid();
  v_device public.devices%rowtype;
  v_fingerprint text;
  v_idem jsonb;
  v_response jsonb;
begin
  if v_uid is null then
    return presisi7_private.response(false, 'UNAUTHENTICATED', 'Sesi tidak valid.', '{}'::jsonb, v_correlation_id);
  end if;

  v_role := public.get_my_role();
  if v_role is null or v_role <> 'admin' then
    return presisi7_private.response(false, 'FORBIDDEN', 'Hanya admin yang dapat mencabut perangkat.', '{}'::jsonb, v_correlation_id);
  end if;

  if p_device_id is null or p_reason is null or char_length(trim(p_reason)) < 5 then
    return presisi7_private.response(false, 'VALIDATION_ERROR', 'Perangkat dan alasan minimal 5 karakter wajib diisi.', '{}'::jsonb, v_correlation_id);
  end if;

  v_fingerprint := presisi7_private.fingerprint(array['revoke_device', p_device_id::text, trim(p_reason)]);
  v_idem := presisi7_private.check_idempotent(p_idempotency_key, 'revoke_device', v_fingerprint);
  if v_idem is not null then
    if v_idem->>'status' = 'conflict' then
      return presisi7_private.response(false, 'IDEMPOTENCY_CONFLICT', 'Idempotency key sudah dipakai untuk permintaan berbeda.', '{}'::jsonb, v_correlation_id);
    end if;
    if v_idem->'response' is null then
      return presisi7_private.response(false, 'CONFLICT', 'Permintaan dengan idempotency key ini masih diproses.', '{}'::jsonb, v_correlation_id);
    end if;
    return jsonb_set(v_idem->'response', '{data}',
      coalesce(v_idem->'response'->'data', '{}'::jsonb) || jsonb_build_object('replayed', true), true);
  end if;

  select d.* into v_device from public.devices d where d.id = p_device_id for update;

  if not found then
    return presisi7_private.response(false, 'NOT_FOUND', 'Perangkat tidak ditemukan.', '{}'::jsonb, v_correlation_id);
  end if;

  if v_device.revoked_at is not null then
    return presisi7_private.response(false, 'CONFLICT', 'Perangkat sudah dicabut.', '{}'::jsonb, v_correlation_id);
  end if;

  v_idem := presisi7_private.claim_idempotent(p_idempotency_key, 'revoke_device', v_fingerprint);
  if v_idem->>'status' = 'conflict' then
    return presisi7_private.response(false, 'IDEMPOTENCY_CONFLICT', 'Idempotency key sudah dipakai untuk permintaan berbeda.', '{}'::jsonb, v_correlation_id);
  end if;
  if v_idem->>'status' = 'replay' then
    if v_idem->'response' is null then
      return presisi7_private.response(false, 'CONFLICT', 'Permintaan dengan idempotency key ini masih diproses.', '{}'::jsonb, v_correlation_id);
    end if;
    return jsonb_set(v_idem->'response', '{data}',
      coalesce(v_idem->'response'->'data', '{}'::jsonb) || jsonb_build_object('replayed', true), true);
  end if;

  update public.devices
  set is_active = false,
      revoked_at = clock_timestamp(),
      revoked_by = v_uid
  where id = v_device.id
  returning * into v_device;

  perform presisi7_private.write_audit(
    v_uid,
    'device.revoke',
    'devices',
    v_device.id,
    jsonb_build_object('is_active', true, 'revoked_at', null),
    jsonb_build_object('device_id', v_device.id, 'is_active', v_device.is_active, 'revoked_at', v_device.revoked_at),
    trim(p_reason),
    v_correlation_id
  );

  v_response := presisi7_private.response(
    true,
    'DEVICE_REVOKED',
    'Perangkat berhasil dicabut.',
    jsonb_build_object(
      'device_id', v_device.id,
      'device_name', v_device.name,
      'revoked_at', to_char(v_device.revoked_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
      'replayed', false
    ),
    v_correlation_id
  );

  perform presisi7_private.finish_idempotent(p_idempotency_key, v_response);

  return v_response;
end;
$$;

revoke all on function public.rpc_revoke_device(uuid, text, uuid) from public, anon;
grant execute on function public.rpc_revoke_device(uuid, text, uuid) to authenticated;

create or replace function public.rpc_rotate_device_secret(
  p_device_id uuid,
  p_idempotency_key uuid default gen_random_uuid()
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, extensions
as $$
declare
  v_uid uuid := (select auth.uid());
  v_role public.app_role;
  v_correlation_id uuid := gen_random_uuid();
  v_device public.devices%rowtype;
  v_raw_secret text;
  v_fingerprint text;
  v_idem jsonb;
  v_stored jsonb;
begin
  if v_uid is null then
    return presisi7_private.response(false, 'UNAUTHENTICATED', 'Sesi tidak valid.', '{}'::jsonb, v_correlation_id);
  end if;

  v_role := public.get_my_role();
  if v_role is null or v_role <> 'admin' then
    return presisi7_private.response(false, 'FORBIDDEN', 'Hanya admin yang dapat merotasi secret perangkat.', '{}'::jsonb, v_correlation_id);
  end if;

  if p_device_id is null then
    return presisi7_private.response(false, 'VALIDATION_ERROR', 'Perangkat wajib dipilih.', '{}'::jsonb, v_correlation_id);
  end if;

  v_fingerprint := presisi7_private.fingerprint(array['rotate_device_secret', p_device_id::text]);
  v_idem := presisi7_private.check_idempotent(p_idempotency_key, 'rotate_device_secret', v_fingerprint);
  if v_idem is not null then
    if v_idem->>'status' = 'conflict' then
      return presisi7_private.response(false, 'IDEMPOTENCY_CONFLICT', 'Idempotency key sudah dipakai untuk permintaan berbeda.', '{}'::jsonb, v_correlation_id);
    end if;
    if v_idem->'response' is null then
      return presisi7_private.response(false, 'CONFLICT', 'Permintaan dengan idempotency key ini masih diproses.', '{}'::jsonb, v_correlation_id);
    end if;
    return jsonb_set(v_idem->'response', '{data}',
      coalesce(v_idem->'response'->'data', '{}'::jsonb) || jsonb_build_object('secret_shown_once', true, 'replayed', true), true);
  end if;

  select d.* into v_device
  from public.devices d
  where d.id = p_device_id
    and d.is_active = true
    and d.revoked_at is null
  for update;

  if not found then
    return presisi7_private.response(false, 'NOT_FOUND', 'Perangkat aktif tidak ditemukan.', '{}'::jsonb, v_correlation_id);
  end if;

  v_idem := presisi7_private.claim_idempotent(p_idempotency_key, 'rotate_device_secret', v_fingerprint);
  if v_idem->>'status' = 'conflict' then
    return presisi7_private.response(false, 'IDEMPOTENCY_CONFLICT', 'Idempotency key sudah dipakai untuk permintaan berbeda.', '{}'::jsonb, v_correlation_id);
  end if;
  if v_idem->>'status' = 'replay' then
    if v_idem->'response' is null then
      return presisi7_private.response(false, 'CONFLICT', 'Permintaan dengan idempotency key ini masih diproses.', '{}'::jsonb, v_correlation_id);
    end if;
    return jsonb_set(v_idem->'response', '{data}',
      coalesce(v_idem->'response'->'data', '{}'::jsonb) || jsonb_build_object('secret_shown_once', true, 'replayed', true), true);
  end if;

  v_raw_secret := encode(extensions.gen_random_bytes(32), 'hex');

  update public.devices
  set device_secret_hash = encode(extensions.digest(v_raw_secret, 'sha256'), 'hex')
  where id = v_device.id
  returning * into v_device;

  perform presisi7_private.write_audit(
    v_uid,
    'device.secret_rotated',
    'devices',
    v_device.id,
    null,
    jsonb_build_object('device_id', v_device.id, 'rotated_at', clock_timestamp()),
    null,
    v_correlation_id
  );

  v_stored := presisi7_private.response(
    true,
    'DEVICE_SECRET_ROTATED',
    'Secret perangkat berhasil dirotasi. Secret hanya ditampilkan sekali.',
    jsonb_build_object(
      'device_id', v_device.id,
      'device_name', v_device.name,
      'secret_shown_once', true,
      'replayed', false
    ),
    v_correlation_id
  );

  perform presisi7_private.finish_idempotent(p_idempotency_key, v_stored);

  return jsonb_set(v_stored, '{data}',
    (v_stored->'data') || jsonb_build_object('device_secret', v_raw_secret), true);
end;
$$;

revoke all on function public.rpc_rotate_device_secret(uuid, uuid) from public, anon;
grant execute on function public.rpc_rotate_device_secret(uuid, uuid) to authenticated;
