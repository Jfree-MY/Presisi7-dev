-- Presisi7 | Function privilege invariants
-- Read-only regression guard for database function grants. Everything is
-- rolled back; no fixtures are written.
--   supabase db query --linked --file supabase/tests/database/function_grants_smoke.sql

begin;

do $$
declare
  v_offender text;
begin
  -- anon must not execute any function in exposed or private schemas.
  select p.oid::regprocedure::text
  into v_offender
  from pg_proc p
  join pg_namespace n on n.oid = p.pronamespace
  where n.nspname in ('public', 'presisi7_private')
    and has_function_privilege('anon', p.oid, 'EXECUTE')
  order by 1
  limit 1;

  if v_offender is not null then
    raise exception 'anon must not execute function: %', v_offender;
  end if;

  -- No function may be executable by PUBLIC through default or explicit grants.
  select p.oid::regprocedure::text
  into v_offender
  from pg_proc p
  join pg_namespace n on n.oid = p.pronamespace
  where n.nspname in ('public', 'presisi7_private')
    and (p.proacl is null
      or exists (select 1 from aclexplode(p.proacl) a where a.grantee = 0))
  order by 1
  limit 1;

  if v_offender is not null then
    raise exception 'PUBLIC must not execute function: %', v_offender;
  end if;

  -- Private helpers stay private even for authenticated users.
  select p.oid::regprocedure::text
  into v_offender
  from pg_proc p
  join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'presisi7_private'
    and has_function_privilege('authenticated', p.oid, 'EXECUTE')
  order by 1
  limit 1;

  if v_offender is not null then
    raise exception 'authenticated must not execute private function: %', v_offender;
  end if;

  -- Every SECURITY DEFINER function must pin search_path.
  select p.oid::regprocedure::text
  into v_offender
  from pg_proc p
  join pg_namespace n on n.oid = p.pronamespace
  where n.nspname in ('public', 'presisi7_private')
    and p.prosecdef
    and (p.proconfig is null
      or not exists (
        select 1 from unnest(p.proconfig) c where c like 'search_path=%'
      ))
  order by 1
  limit 1;

  if v_offender is not null then
    raise exception 'SECURITY DEFINER function without search_path: %', v_offender;
  end if;
end;
$$;

rollback;
