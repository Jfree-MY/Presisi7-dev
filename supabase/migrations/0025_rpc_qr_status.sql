-- Presisi7 | Fase 2 | Migration 0025
-- Read model for QR management. Students without a token must still appear, so
-- this is a dedicated RPC instead of filtering the token table.

create or replace function public.rpc_list_student_qr_status(
  p_class_id uuid default null,
  p_search text default null,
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
  v_search text := nullif(trim(coalesce(p_search, '')), '');
  v_limit integer := coalesce(p_limit, 100);
  v_offset integer := coalesce(p_offset, 0);
  v_year public.academic_years%rowtype;
  v_rows jsonb := '[]'::jsonb;
  v_total bigint := 0;
begin
  if v_uid is null then
    return presisi7_private.response(false, 'UNAUTHENTICATED', 'Sesi tidak valid.', '{}'::jsonb, v_correlation_id);
  end if;

  v_role := public.get_my_role();
  if v_role is null or v_role not in ('admin', 'petugas_tu') then
    return presisi7_private.response(false, 'FORBIDDEN', 'Anda tidak berwenang mengelola QR siswa.', '{}'::jsonb, v_correlation_id);
  end if;

  if v_limit < 1 or v_limit > 500 or v_offset < 0 then
    return presisi7_private.response(false, 'VALIDATION_ERROR', 'Limit 1-500 dan offset tidak boleh negatif.', '{}'::jsonb, v_correlation_id);
  end if;

  select * into v_year from public.academic_years where is_active = true limit 1;

  select count(*)
    into v_total
  from public.students s
  left join lateral (
    select e.class_id, c.name as class_name
    from public.student_enrollments e
    join public.classes c on c.id = e.class_id
    where e.student_id = s.id
      and e.is_active = true
      and e.academic_year_id = v_year.id
    order by e.effective_from desc
    limit 1
  ) enrollment on true
  where s.is_active = true
    and (p_class_id is null or enrollment.class_id = p_class_id)
    and (
      v_search is null
      or s.full_name ilike '%' || v_search || '%'
      or s.nis ilike '%' || v_search || '%'
    );

  select coalesce(jsonb_agg(to_jsonb(q) order by q.class_name nulls last, q.full_name), '[]'::jsonb)
    into v_rows
  from (
    select
      s.id as student_id,
      s.nis,
      s.full_name,
      enrollment.class_id,
      enrollment.class_name,
      t.id as token_id,
      to_char(t.issued_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') as issued_at,
      to_char(t.revoked_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') as revoked_at,
      (t.id is not null) as has_active_token
    from public.students s
    left join lateral (
      select e.class_id, c.name as class_name
      from public.student_enrollments e
      join public.classes c on c.id = e.class_id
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
      )
    order by enrollment.class_name nulls last, s.full_name
    limit v_limit
    offset v_offset
  ) q;

  return presisi7_private.response(
    true,
    'QR_STATUS_LISTED',
    'Status QR siswa berhasil diambil.',
    jsonb_build_object(
      'students', v_rows,
      'total', v_total,
      'limit', v_limit,
      'offset', v_offset,
      'academic_year_id', v_year.id
    ),
    v_correlation_id
  );
end;
$$;

revoke all on function public.rpc_list_student_qr_status(uuid, text, integer, integer) from public, anon;
grant execute on function public.rpc_list_student_qr_status(uuid, text, integer, integer) to authenticated;
