-- Run after `supabase db reset` using psql or Supabase SQL test runner.
do $$
declare
  missing_tables text[];
  table_name text;
  required_tables text[] := array[
    'school_settings','profiles','academic_years','classes','students','student_enrollments',
    'qr_tokens','devices','schedules','school_calendar','attendance_requests','attendance',
    'attendance_events','audit_logs'
  ];
begin
  foreach table_name in array required_tables loop
    if to_regclass(format('public.%I', table_name)) is null then
      missing_tables := array_append(missing_tables, table_name);
    end if;
  end loop;
  if coalesce(array_length(missing_tables, 1), 0) > 0 then
    raise exception 'Missing required tables: %', array_to_string(missing_tables, ', ');
  end if;
  if (select count(*) from public.school_settings) <> 1 then
    raise exception 'school_settings must contain exactly one baseline row';
  end if;
  if exists (
    select 1 from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relname in ('attendance','attendance_events','audit_logs')
      and c.relrowsecurity is false
  ) then
    raise exception 'RLS must be enabled for all transactional tables';
  end if;
  if exists (
    select 1 from pg_policies
    where schemaname = 'public'
      and tablename in ('attendance','attendance_events','audit_logs')
      and cmd in ('INSERT','UPDATE','DELETE','ALL')
  ) then
    raise exception 'Direct DML policy detected on immutable transactional tables';
  end if;
  if has_table_privilege('authenticated', 'public.attendance', 'INSERT')
     or has_table_privilege('authenticated', 'public.attendance', 'UPDATE')
     or has_table_privilege('authenticated', 'public.attendance', 'DELETE') then
    raise exception 'authenticated must not have direct DML privileges on attendance';
  end if;
  if has_table_privilege('authenticated', 'public.attendance_events', 'INSERT')
     or has_table_privilege('authenticated', 'public.attendance_events', 'UPDATE')
     or has_table_privilege('authenticated', 'public.attendance_events', 'DELETE') then
    raise exception 'authenticated must not have direct DML privileges on attendance_events';
  end if;
  if has_table_privilege('authenticated', 'public.audit_logs', 'INSERT')
     or has_table_privilege('authenticated', 'public.audit_logs', 'UPDATE')
     or has_table_privilege('authenticated', 'public.audit_logs', 'DELETE') then
    raise exception 'authenticated must not have direct DML privileges on audit_logs';
  end if;
  if has_table_privilege('authenticated', 'public.qr_tokens', 'SELECT') then
    raise exception 'authenticated must not read QR token hashes';
  end if;
  if has_table_privilege('authenticated', 'public.devices', 'SELECT') then
    raise exception 'authenticated must not read device secret hashes';
  end if;
end;
$$;
