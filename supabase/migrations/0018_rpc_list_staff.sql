-- Presisi7 | Fase 2 | Migration 0018
-- Role is not part of the profiles SELECT grant, so admin/TU need a small RPC
-- to populate staff pickers such as the homeroom teacher field.

create or replace function public.rpc_list_staff(
  p_roles public.app_role[] default null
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
    return presisi7_private.response(false, 'FORBIDDEN', 'Anda tidak berwenang melihat daftar staf.', '{}'::jsonb, v_correlation_id);
  end if;

  select coalesce(jsonb_agg(to_jsonb(p) order by p.full_name), '[]'::jsonb)
    into v_rows
  from (
    select pr.id, pr.full_name, pr.role, pr.is_active
    from public.profiles pr
    where pr.is_active = true
      and (p_roles is null or pr.role = any(p_roles))
    order by pr.full_name
  ) p;

  return presisi7_private.response(
    true,
    'STAFF_LISTED',
    'Daftar staf berhasil diambil.',
    jsonb_build_object('staff', v_rows, 'total', jsonb_array_length(v_rows)),
    v_correlation_id
  );
end;
$$;

revoke all on function public.rpc_list_staff(public.app_role[]) from public, anon;
grant execute on function public.rpc_list_staff(public.app_role[]) to authenticated;
