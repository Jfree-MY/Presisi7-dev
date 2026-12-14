-- Presisi7 | Migration 0055
-- Cetak ulang kartu QR tanpa menerbitkan token baru.
--
-- QR pada kartu yang sudah ada dapat dibangun ulang dari ID token. Scanner
-- menerima dua bentuk nilai QR:
--   1. ID token (UUID) untuk kartu hasil cetak ulang dan kartu baru.
--   2. Token mentah 64 hex untuk kartu lama yang sudah dicetak sebelumnya.
-- Keduanya berakhir pada baris qr_tokens yang sama, sehingga aturan scan,
-- idempotensi, dan audit tidak berubah.

alter function public.rpc_scan_qr_attendance(text, uuid, text, text, uuid)
  rename to rpc_scan_qr_attendance_legacy;

revoke all on function public.rpc_scan_qr_attendance_legacy(text, uuid, text, text, uuid)
  from public, anon, authenticated;

create or replace function public.rpc_scan_qr_attendance(
  p_raw_token text,
  p_device_id uuid,
  p_device_secret text,
  p_mode text default 'auto',
  p_idempotency_key uuid default gen_random_uuid()
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_value text := lower(trim(coalesce(p_raw_token, '')));
  v_hash text;
  v_correlation_id uuid := gen_random_uuid();
begin
  if v_value ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    select t.token_hash into v_hash
    from public.qr_tokens t
    where t.id = v_value::uuid
      and t.revoked_at is null;

    if v_hash is null then
      return presisi7_private.response(false, 'INVALID_QR_TOKEN', 'Token QR tidak valid.', '{}'::jsonb, v_correlation_id);
    end if;

    v_value := v_hash;
  end if;

  return public.rpc_scan_qr_attendance_legacy(
    v_value,
    p_device_id,
    p_device_secret,
    p_mode,
    p_idempotency_key
  );
end;
$$;

revoke all on function public.rpc_scan_qr_attendance(text, uuid, text, text, uuid) from public, anon;
grant execute on function public.rpc_scan_qr_attendance(text, uuid, text, text, uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- Pencabutan banyak kartu dalam satu transaksi.
-- ---------------------------------------------------------------------------
create or replace function public.rpc_bulk_revoke_qr_tokens(
  p_token_ids uuid[],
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
  v_reason text := trim(coalesce(p_reason, ''));
  v_ids uuid[];
  v_token public.qr_tokens%rowtype;
  v_revoked integer := 0;
  v_skipped integer := 0;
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

  if p_token_ids is null or cardinality(p_token_ids) = 0 then
    return presisi7_private.response(false, 'VALIDATION_ERROR', 'Pilih minimal satu kartu.', '{}'::jsonb, v_correlation_id);
  end if;

  if cardinality(p_token_ids) > 500 then
    return presisi7_private.response(false, 'VALIDATION_ERROR', 'Maksimal 500 kartu per pencabutan.', '{}'::jsonb, v_correlation_id);
  end if;

  if char_length(v_reason) < 5 then
    return presisi7_private.response(false, 'VALIDATION_ERROR', 'Alasan minimal 5 karakter wajib diisi.', '{}'::jsonb, v_correlation_id);
  end if;

  v_ids := array(select distinct unnest(p_token_ids) order by 1);

  v_fingerprint := presisi7_private.fingerprint(
    array['bulk_revoke_qr_tokens', array_to_string(v_ids, ','), v_reason]
  );
  v_idem := presisi7_private.check_idempotent(p_idempotency_key, 'bulk_revoke_qr_tokens', v_fingerprint);
  if v_idem is not null then
    if v_idem->>'status' = 'conflict' then
      return presisi7_private.response(false, 'IDEMPOTENCY_CONFLICT', 'Idempotency key sudah dipakai untuk permintaan berbeda.', '{}'::jsonb, v_correlation_id);
    end if;
    if v_idem->'response' is null then
      return presisi7_private.response(false, 'CONFLICT', 'Permintaan dengan idempotency key ini masih diproses.', '{}'::jsonb, v_correlation_id);
    end if;
    return jsonb_set(v_idem->'response', '{data}', coalesce(v_idem->'response'->'data', '{}'::jsonb) || jsonb_build_object('replayed', true), true);
  end if;

  v_idem := presisi7_private.claim_idempotent(p_idempotency_key, 'bulk_revoke_qr_tokens', v_fingerprint);
  if v_idem->>'status' = 'conflict' then
    return presisi7_private.response(false, 'IDEMPOTENCY_CONFLICT', 'Idempotency key sudah dipakai untuk permintaan berbeda.', '{}'::jsonb, v_correlation_id);
  end if;
  if v_idem->>'status' = 'replay' then
    if v_idem->'response' is null then
      return presisi7_private.response(false, 'CONFLICT', 'Permintaan dengan idempotency key ini masih diproses.', '{}'::jsonb, v_correlation_id);
    end if;
    return jsonb_set(v_idem->'response', '{data}', coalesce(v_idem->'response'->'data', '{}'::jsonb) || jsonb_build_object('replayed', true), true);
  end if;

  for v_token in
    select t.* from public.qr_tokens t
    where t.id = any(v_ids)
      and t.revoked_at is null
    order by t.student_id
    for update
  loop
    update public.qr_tokens
    set revoked_at = clock_timestamp(),
        revoked_by = v_uid,
        revoke_reason = v_reason
    where id = v_token.id;

    perform presisi7_private.write_audit(
      v_uid,
      'qr_token.revoke',
      'qr_tokens',
      v_token.id,
      jsonb_build_object('revoked_at', null),
      jsonb_build_object('token_id', v_token.id, 'student_id', v_token.student_id, 'revoked_at', clock_timestamp()),
      v_reason,
      v_correlation_id
    );

    v_revoked := v_revoked + 1;
  end loop;

  v_skipped := cardinality(v_ids) - v_revoked;

  v_response := presisi7_private.response(
    true,
    'QR_TOKENS_REVOKED',
    'Kartu QR dicabut.',
    jsonb_build_object('revoked_count', v_revoked, 'skipped_count', v_skipped, 'replayed', false),
    v_correlation_id
  );

  perform presisi7_private.finish_idempotent(p_idempotency_key, v_response);
  return v_response;
end;
$$;

revoke all on function public.rpc_bulk_revoke_qr_tokens(uuid[], text, uuid) from public, anon;
grant execute on function public.rpc_bulk_revoke_qr_tokens(uuid[], text, uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- Ringkasan status untuk header daftar: total, aktif, dan belum punya kartu.
-- ---------------------------------------------------------------------------
create or replace function public.rpc_qr_summary(
  p_class_id uuid default null,
  p_search text default null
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
  v_search text := nullif(trim(coalesce(p_search, '')), '');
  v_year public.academic_years%rowtype;
  v_total bigint := 0;
  v_active bigint := 0;
begin
  if v_uid is null then
    return presisi7_private.response(false, 'UNAUTHENTICATED', 'Sesi tidak valid.', '{}'::jsonb, v_correlation_id);
  end if;

  v_role := public.get_my_role();
  if v_role is null or v_role not in ('admin', 'petugas_tu') then
    return presisi7_private.response(false, 'FORBIDDEN', 'Anda tidak berwenang mengelola QR siswa.', '{}'::jsonb, v_correlation_id);
  end if;

  select * into v_year from public.academic_years where is_active = true limit 1;

  select count(*),
         count(*) filter (where t.id is not null)
    into v_total, v_active
  from public.students s
  left join lateral (
    select e.class_id
    from public.student_enrollments e
    where e.student_id = s.id
      and e.is_active = true
      and e.academic_year_id = v_year.id
    order by e.effective_from desc
    limit 1
  ) enrollment on true
  left join public.qr_tokens t
    on t.student_id = s.id
   and t.revoked_at is null
  where s.is_active = true
    and (p_class_id is null or enrollment.class_id = p_class_id)
    and (
      v_search is null
      or s.full_name ilike '%' || v_search || '%'
      or s.nis ilike '%' || v_search || '%'
    );

  return presisi7_private.response(
    true,
    'QR_SUMMARY',
    'Ringkasan status QR dimuat.',
    jsonb_build_object(
      'total', v_total,
      'active', v_active,
      'missing', greatest(v_total - v_active, 0)
    ),
    v_correlation_id
  );
end;
$$;

revoke all on function public.rpc_qr_summary(uuid, text) from public, anon;
grant execute on function public.rpc_qr_summary(uuid, text) to authenticated;
