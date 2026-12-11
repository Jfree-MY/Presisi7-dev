-- Presisi7 | Migration 0042
-- Akun yang dibuat atau direset oleh admin memakai password sementara. Flag ini
-- memaksa pengguna mengganti password sebelum memakai aplikasi. Pengguna
-- membersihkan flag lewat RPC setelah password berhasil diubah.

alter table public.profiles
  add column if not exists must_change_password boolean not null default false;

-- The app reads this flag from its own profile row. Column-level SELECT already
-- exists for id/full_name/is_active; add the new column to that grant.
grant select (must_change_password) on public.profiles to authenticated;

create or replace function public.rpc_mark_password_changed()
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_uid uuid := (select auth.uid());
  v_correlation_id uuid := gen_random_uuid();
begin
  if v_uid is null then
    return presisi7_private.response(
      false,
      'UNAUTHENTICATED',
      'Sesi tidak valid.',
      '{}'::jsonb,
      v_correlation_id
    );
  end if;

  update public.profiles
  set must_change_password = false
  where id = v_uid;

  return presisi7_private.response(
    true,
    'PASSWORD_MARKED',
    'Status password sementara diperbarui.',
    '{}'::jsonb,
    v_correlation_id
  );
end;
$$;

revoke all on function public.rpc_mark_password_changed() from public;
revoke all on function public.rpc_mark_password_changed() from anon;
grant execute on function public.rpc_mark_password_changed() to authenticated;
