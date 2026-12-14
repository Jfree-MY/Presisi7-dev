-- Presisi7 | Migration 0056
-- Perbaikan scan kartu QR berbasis ID token.
--
-- Migration 0055 membungkus fungsi scan lama dengan wrapper yang mengubah UUID
-- menjadi token_hash, lalu meneruskannya ke fungsi lama. Fungsi lama selalu
-- melakukan SHA-256 terhadap input, sehingga hash ter-hash dua kali dan semua
-- kartu berbasis UUID ditolak sebagai INVALID_QR_TOKEN.
--
-- Perbaikan ini memindahkan dukungan UUID ke dalam fungsi scan itu sendiri:
-- UUID dicari langsung ke qr_tokens.id, sedangkan token 64 hex lama tetap
-- di-hash seperti sebelumnya. Fungsi wrapper dihapus.

do $$
declare
  v_src text;
  v_new text;
  v_lookup text := $lookup$
  if lower(trim(p_raw_token)) ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    select t.token_hash into v_token_hash
    from public.qr_tokens t
    where t.id = lower(trim(p_raw_token))::uuid
      and t.revoked_at is null;
  else
    v_token_hash := encode(extensions.digest(lower(trim(p_raw_token)), 'sha256'), 'hex');
  end if;
$lookup$;
begin
  v_src := pg_get_functiondef('public.rpc_scan_qr_attendance_legacy(text,uuid,text,text,uuid)'::regprocedure);

  v_new := replace(
    v_src,
    'p_raw_token !~* ''^[a-f0-9]{64}$''',
    'p_raw_token !~* ''^([a-f0-9]{64}|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$'''
  );

  v_new := replace(
    v_new,
    'v_token_hash := encode(extensions.digest(lower(trim(p_raw_token)), ''sha256''), ''hex'');',
    v_lookup
  );

  if v_new = v_src or position('where t.id = lower(trim(p_raw_token))::uuid' in v_new) = 0 then
    raise exception 'Gagal menambal fungsi scan QR: pola sumber tidak ditemukan.';
  end if;

  execute v_new;
end;
$$;

drop function if exists public.rpc_scan_qr_attendance(text, uuid, text, text, uuid);

alter function public.rpc_scan_qr_attendance_legacy(text, uuid, text, text, uuid)
  rename to rpc_scan_qr_attendance;

revoke all on function public.rpc_scan_qr_attendance(text, uuid, text, text, uuid)
  from public, anon;
grant execute on function public.rpc_scan_qr_attendance(text, uuid, text, text, uuid)
  to authenticated;
