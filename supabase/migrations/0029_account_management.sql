-- Presisi7 | Account management: list all master accounts (including inactive)
-- and expose the linked auth user id for student accounts so admin actions can
-- reset passwords or toggle login access.

create or replace function public.rpc_list_master_accounts(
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
  v_term text := nullif(trim(coalesce(p_search, '')), '');
  v_rows jsonb := '[]'::jsonb;
begin
  if v_uid is null then
    return presisi7_private.response(false, 'UNAUTHENTICATED', 'Sesi tidak valid.', '{}'::jsonb, v_correlation_id);
  end if;

  v_role := public.get_my_role();
  if v_role is null or v_role <> 'admin' then
    return presisi7_private.response(false, 'FORBIDDEN', 'Hanya admin yang dapat melihat akun master.', '{}'::jsonb, v_correlation_id);
  end if;

  select coalesce(jsonb_agg(to_jsonb(p) order by p.full_name), '[]'::jsonb)
    into v_rows
  from (
    select
      pr.id,
      pr.full_name,
      pr.role,
      pr.is_active,
      au.email,
      (
        select count(*)::integer
        from public.classes c
        where c.homeroom_teacher_id = pr.id
      ) as homeroom_class_count
    from public.profiles pr
    left join auth.users au on au.id = pr.id
    where pr.role in ('admin', 'petugas_tu', 'wali_kelas')
      and (
        v_term is null
        or pr.full_name ilike '%' || v_term || '%'
        or coalesce(au.email, '') ilike '%' || v_term || '%'
      )
    order by pr.full_name
  ) p;

  return presisi7_private.response(
    true,
    'MASTER_ACCOUNTS_LISTED',
    'Daftar akun master berhasil diambil.',
    jsonb_build_object('staff', v_rows, 'total', jsonb_array_length(v_rows)),
    v_correlation_id
  );
end;
$$;

revoke all on function public.rpc_list_master_accounts(text) from public, anon;
grant execute on function public.rpc_list_master_accounts(text) to authenticated;

create or replace function public.rpc_list_student_accounts(
  p_search text default null,
  p_page integer default 1,
  p_page_size integer default 50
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
  v_term text := nullif(trim(coalesce(p_search, '')), '');
  v_page integer := greatest(coalesce(p_page, 1), 1);
  v_page_size integer := least(greatest(coalesce(p_page_size, 50), 1), 100);
  v_rows jsonb := '[]'::jsonb;
  v_total integer := 0;
begin
  if v_uid is null then
    return presisi7_private.response(false, 'UNAUTHENTICATED', 'Sesi tidak valid.', '{}'::jsonb, v_correlation_id);
  end if;

  v_role := public.get_my_role();
  if v_role is null or v_role <> 'admin' then
    return presisi7_private.response(false, 'FORBIDDEN', 'Hanya admin yang dapat melihat akun siswa.', '{}'::jsonb, v_correlation_id);
  end if;

  select count(*)::integer
    into v_total
  from public.students s
  where v_term is null
     or s.full_name ilike '%' || v_term || '%'
     or s.nis ilike '%' || v_term || '%';

  select coalesce(jsonb_agg(to_jsonb(t) order by t.full_name), '[]'::jsonb)
    into v_rows
  from (
    select
      s.id,
      s.nis,
      s.full_name,
      s.gender,
      s.is_active,
      s.user_id,
      (s.user_id is not null) as has_account,
      c.name as class_name
    from public.students s
    left join lateral (
      select cl.name
      from public.student_enrollments e
      join public.classes cl on cl.id = e.class_id
      where e.student_id = s.id
        and e.is_active
        and e.effective_to is null
      order by e.effective_from desc
      limit 1
    ) c on true
    where v_term is null
       or s.full_name ilike '%' || v_term || '%'
       or s.nis ilike '%' || v_term || '%'
    order by s.full_name
    limit v_page_size
    offset (v_page - 1) * v_page_size
  ) t;

  return presisi7_private.response(
    true,
    'STUDENT_ACCOUNTS_LISTED',
    'Daftar akun siswa berhasil diambil.',
    jsonb_build_object(
      'rows', v_rows,
      'total', v_total,
      'page', v_page,
      'page_size', v_page_size
    ),
    v_correlation_id
  );
end;
$$;

revoke all on function public.rpc_list_student_accounts(text, integer, integer) from public, anon;
grant execute on function public.rpc_list_student_accounts(text, integer, integer) to authenticated;
