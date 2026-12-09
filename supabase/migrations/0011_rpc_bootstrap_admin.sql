-- Presisi7 | Fase 2 | Migration 0011
-- One-time bootstrap for the very first administrator. Sign-ups are disabled
-- for this project, so a fresh deployment can only be bootstrapped by an
-- account that an operator created in Supabase Auth. No password is stored.

create or replace function public.rpc_bootstrap_admin(
  p_full_name text
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_uid uuid := (select auth.uid());
  v_correlation_id uuid := gen_random_uuid();
  v_profile public.profiles%rowtype;
begin
  if v_uid is null then
    return presisi7_private.response(false, 'UNAUTHENTICATED', 'Sesi tidak valid.', '{}'::jsonb, v_correlation_id);
  end if;

  if p_full_name is null or char_length(trim(p_full_name)) < 2 or char_length(trim(p_full_name)) > 160 then
    return presisi7_private.response(false, 'VALIDATION_ERROR', 'Nama lengkap harus 2-160 karakter.', '{}'::jsonb, v_correlation_id);
  end if;

  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('presisi7_bootstrap_admin', 0)
  );

  if exists (select 1 from public.profiles) then
    return presisi7_private.response(false, 'FORBIDDEN', 'Bootstrap admin sudah pernah dilakukan.', '{}'::jsonb, v_correlation_id);
  end if;

  insert into public.profiles (id, full_name, role, is_active)
  values (v_uid, trim(p_full_name), 'admin', true)
  returning * into v_profile;

  perform presisi7_private.write_audit(
    v_uid,
    'profile.bootstrap_admin',
    'profiles',
    v_profile.id,
    null,
    jsonb_build_object('profile_id', v_profile.id, 'role', v_profile.role),
    'Bootstrap admin pertama',
    v_correlation_id
  );

  return presisi7_private.response(
    true,
    'ADMIN_BOOTSTRAPPED',
    'Akun admin pertama berhasil dibuat.',
    jsonb_build_object(
      'profile_id', v_profile.id,
      'full_name', v_profile.full_name,
      'role', v_profile.role,
      'correlation_id', v_correlation_id
    ),
    v_correlation_id
  );
end;
$$;

revoke all on function public.rpc_bootstrap_admin(text) from public, anon;
grant execute on function public.rpc_bootstrap_admin(text) to authenticated;
