-- Presisi7 | Fase 2 | Migration 0005
-- Private helper schema, idempotency, rate limiting, job runs, and integrity
-- adjustments required by the transactional RPC layer. This migration is
-- additive and does not edit already-applied migrations.

create schema if not exists presisi7_private;
revoke all on schema presisi7_private from public, anon, authenticated;
grant usage on schema presisi7_private to service_role;

-- ---------------------------------------------------------------------------
-- Operational tables (never exposed through the Data API)
-- ---------------------------------------------------------------------------

create table presisi7_private.idempotency_keys (
  key uuid primary key,
  scope text not null check (char_length(trim(scope)) between 1 and 60),
  fingerprint text not null check (fingerprint ~ '^[a-f0-9]{64}$'),
  response jsonb,
  created_at timestamptz not null default now(),
  completed_at timestamptz
);
create index idempotency_keys_created_at_idx
  on presisi7_private.idempotency_keys (created_at);

create table presisi7_private.rate_limits (
  bucket text not null,
  window_start timestamptz not null,
  hit_count integer not null default 0 check (hit_count >= 0),
  primary key (bucket, window_start)
);
create index rate_limits_window_start_idx
  on presisi7_private.rate_limits (window_start);

create table presisi7_private.device_pairings (
  id uuid primary key default gen_random_uuid(),
  code_hash text not null unique check (code_hash ~ '^[a-f0-9]{64}$'),
  device_name text not null check (char_length(trim(device_name)) between 2 and 100),
  location text,
  created_by uuid not null references public.profiles(id) on delete restrict,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  consumed_at timestamptz,
  consumed_device_id uuid references public.devices(id) on delete restrict,
  constraint device_pairing_consumption_consistent check (
    (consumed_at is null and consumed_device_id is null)
    or (consumed_at is not null and consumed_device_id is not null)
  ),
  constraint device_pairing_expiry_after_creation check (expires_at > created_at)
);

create table presisi7_private.job_runs (
  id uuid primary key default gen_random_uuid(),
  job_name text not null check (char_length(trim(job_name)) between 2 and 60),
  run_date date,
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  status text not null default 'running'
    check (status in ('running','success','partial','failed','skipped')),
  processed integer not null default 0 check (processed >= 0),
  skipped integer not null default 0 check (skipped >= 0),
  failed integer not null default 0 check (failed >= 0),
  detail jsonb not null default '{}'::jsonb
);
create index job_runs_name_started_idx
  on presisi7_private.job_runs (job_name, started_at desc);

-- ---------------------------------------------------------------------------
-- Integrity adjustments
-- ---------------------------------------------------------------------------

-- Piket may convert today's hadir/terlambat to bolos without changing the
-- recorded timestamps (PRD 8.3). The original constraint forced every
-- non-present status to have no timestamps, so bolos needs its own branch.
alter table public.attendance drop constraint attendance_check1;
alter table public.attendance
  add constraint attendance_status_time_consistency check (
    (status in ('izin','sakit','alpa') and check_in_at is null and check_out_at is null)
    or (status in ('hadir','terlambat') and check_in_at is not null)
    or (status = 'bolos')
  );

-- Overlapping pending/approved leave requests for the same student are
-- rejected at the constraint level, which also closes the submit race.
alter table public.attendance_requests
  add constraint attendance_requests_no_overlap
  exclude using gist (
    student_id extensions.gist_uuid_ops with =,
    daterange(start_date, end_date, '[]') with &&
  ) where (status in ('pending','approved'));

create index attendance_requests_student_status_dates_idx
  on public.attendance_requests (student_id, status, start_date, end_date);

create index attendance_class_date_status_idx
  on public.attendance (class_id, attendance_date, status);

-- ---------------------------------------------------------------------------
-- Helper functions
-- ---------------------------------------------------------------------------

create or replace function presisi7_private.response(
  p_success boolean,
  p_code text,
  p_message text,
  p_data jsonb default '{}'::jsonb,
  p_correlation_id uuid default gen_random_uuid()
)
returns jsonb
language sql
immutable
set search_path = pg_catalog
as $$
  select jsonb_build_object(
    'success', p_success,
    'code', p_code,
    'message', p_message,
    'data', coalesce(p_data, '{}'::jsonb),
    'correlation_id', coalesce(p_correlation_id, gen_random_uuid())
  );
$$;

create or replace function presisi7_private.consume_rate_limit(
  p_bucket text,
  p_limit integer,
  p_window_seconds integer
)
returns boolean
language plpgsql
security definer
set search_path = pg_catalog, presisi7_private
as $$
declare
  v_window_start timestamptz;
  v_count integer;
begin
  if p_limit <= 0 or p_window_seconds <= 0 then
    return false;
  end if;

  v_window_start := to_timestamp(
    floor(extract(epoch from clock_timestamp()) / p_window_seconds) * p_window_seconds
  );

  insert into presisi7_private.rate_limits (bucket, window_start, hit_count)
  values (left(p_bucket, 200), v_window_start, 1)
  on conflict (bucket, window_start)
    do update set hit_count = presisi7_private.rate_limits.hit_count + 1
  returning hit_count into v_count;

  return v_count <= p_limit;
end;
$$;

create or replace function presisi7_private.check_idempotent(
  p_key uuid,
  p_scope text,
  p_fingerprint text
)
returns jsonb
language sql
stable
security definer
set search_path = pg_catalog, presisi7_private
as $$
  select jsonb_build_object(
    'status',
    case
      when ik.scope = p_scope and ik.fingerprint = p_fingerprint then 'replay'
      else 'conflict'
    end,
    'response', ik.response
  )
  from presisi7_private.idempotency_keys ik
  where ik.key = p_key;
$$;

create or replace function presisi7_private.claim_idempotent(
  p_key uuid,
  p_scope text,
  p_fingerprint text
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, presisi7_private
as $$
declare
  v_inserted boolean;
  v_scope text;
  v_fingerprint text;
  v_response jsonb;
begin
  if random() < 0.01 then
    delete from presisi7_private.idempotency_keys
    where created_at < clock_timestamp() - interval '7 days';
  end if;

  insert into presisi7_private.idempotency_keys (key, scope, fingerprint)
  values (p_key, p_scope, p_fingerprint)
  on conflict (key) do nothing;

  get diagnostics v_inserted = row_count;

  if v_inserted then
    return jsonb_build_object('status', 'fresh');
  end if;

  select scope, fingerprint, response
    into v_scope, v_fingerprint, v_response
  from presisi7_private.idempotency_keys
  where key = p_key;

  if v_scope is distinct from p_scope or v_fingerprint is distinct from p_fingerprint then
    return jsonb_build_object('status', 'conflict');
  end if;

  return jsonb_build_object('status', 'replay', 'response', v_response);
end;
$$;

create or replace function presisi7_private.finish_idempotent(
  p_key uuid,
  p_response jsonb
)
returns void
language sql
security definer
set search_path = pg_catalog, presisi7_private
as $$
  update presisi7_private.idempotency_keys
  set response = p_response,
      completed_at = clock_timestamp()
  where key = p_key;
$$;

create or replace function presisi7_private.fingerprint(p_parts text[])
returns text
language sql
immutable
set search_path = pg_catalog, extensions
as $$
  select encode(extensions.digest(array_to_string(p_parts, '|', '<null>'), 'sha256'), 'hex');
$$;

create or replace function presisi7_private.resolve_effective_enrollment(
  p_student_id uuid,
  p_on_date date
)
returns table (class_id uuid, academic_year_id uuid)
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select e.class_id, e.academic_year_id
  from public.student_enrollments e
  where e.student_id = p_student_id
    and e.effective_from <= p_on_date
    and (e.effective_to is null or e.effective_to >= p_on_date)
  order by e.effective_from desc
  limit 1;
$$;

create or replace function presisi7_private.resolve_schedule(
  p_class_id uuid,
  p_on_date date
)
returns public.schedules
language plpgsql
stable
security definer
set search_path = pg_catalog, public
as $$
declare
  v_schedule public.schedules;
  v_day smallint;
begin
  select s.*
    into v_schedule
  from public.school_calendar cal
  join public.schedules s on s.id = cal.schedule_id
  where cal.calendar_date = p_on_date
    and cal.day_type = 'special_schedule'
    and s.is_active;

  if found then
    return v_schedule;
  end if;

  v_day := extract(isodow from p_on_date)::smallint;

  select s.*
    into v_schedule
  from public.schedules s
  where s.is_active
    and s.class_id = p_class_id
    and s.day_of_week = v_day
  order by s.created_at desc
  limit 1;

  if found then
    return v_schedule;
  end if;

  select s.*
    into v_schedule
  from public.schedules s
  where s.is_active
    and s.class_id is null
    and s.day_of_week = v_day
  order by s.created_at desc
  limit 1;

  if found then
    return v_schedule;
  end if;

  return null;
end;
$$;

create or replace function presisi7_private.checkin_status(
  p_local_time time,
  p_on_time time,
  p_grace_minutes integer
)
returns public.attendance_status
language sql
immutable
set search_path = pg_catalog, public
as $$
  select case
    when extract(epoch from p_local_time)
         <= extract(epoch from p_on_time) + (greatest(p_grace_minutes, 0) * 60)
      then 'hadir'::public.attendance_status
    else 'terlambat'::public.attendance_status
  end;
$$;

create or replace function presisi7_private.mask_nis(
  p_nis text,
  p_role public.app_role
)
returns text
language sql
immutable
set search_path = pg_catalog, public
as $$
  select case
    when p_role in ('admin','petugas_tu') then p_nis
    when char_length(p_nis) <= 4 then repeat('*', char_length(p_nis))
    else left(p_nis, 2)
      || repeat('*', greatest(char_length(p_nis) - 4, 0))
      || right(p_nis, 2)
  end;
$$;

create or replace function presisi7_private.write_audit(
  p_actor_id uuid,
  p_action text,
  p_table_name text,
  p_record_id uuid,
  p_old_data jsonb,
  p_new_data jsonb,
  p_reason text,
  p_correlation_id uuid
)
returns uuid
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_role public.app_role;
  v_id uuid;
begin
  select p.role into v_role
  from public.profiles p
  where p.id = p_actor_id;

  insert into public.audit_logs (
    actor_id,
    actor_role_snapshot,
    action,
    table_name,
    record_id,
    old_data,
    new_data,
    reason,
    correlation_id
  )
  values (
    p_actor_id,
    v_role,
    p_action,
    p_table_name,
    p_record_id,
    p_old_data,
    p_new_data,
    p_reason,
    coalesce(p_correlation_id, gen_random_uuid())
  )
  returning id into v_id;

  return v_id;
end;
$$;

create or replace function presisi7_private.wib_date()
returns date
language sql
stable
set search_path = pg_catalog
as $$
  select (clock_timestamp() at time zone 'Asia/Jakarta')::date;
$$;

create or replace function presisi7_private.wib_time()
returns time
language sql
stable
set search_path = pg_catalog
as $$
  select (clock_timestamp() at time zone 'Asia/Jakarta')::time;
$$;

-- ---------------------------------------------------------------------------
-- Privileges for helpers
-- ---------------------------------------------------------------------------

revoke all on function presisi7_private.response(boolean, text, text, jsonb, uuid) from public, anon, authenticated;
revoke all on function presisi7_private.consume_rate_limit(text, integer, integer) from public, anon, authenticated;
revoke all on function presisi7_private.check_idempotent(uuid, text, text) from public, anon, authenticated;
revoke all on function presisi7_private.claim_idempotent(uuid, text, text) from public, anon, authenticated;
revoke all on function presisi7_private.finish_idempotent(uuid, jsonb) from public, anon, authenticated;
revoke all on function presisi7_private.fingerprint(text[]) from public, anon, authenticated;
revoke all on function presisi7_private.resolve_effective_enrollment(uuid, date) from public, anon, authenticated;
revoke all on function presisi7_private.resolve_schedule(uuid, date) from public, anon, authenticated;
revoke all on function presisi7_private.checkin_status(time, time, integer) from public, anon, authenticated;
revoke all on function presisi7_private.mask_nis(text, public.app_role) from public, anon, authenticated;
revoke all on function presisi7_private.write_audit(uuid, text, text, uuid, jsonb, jsonb, text, uuid) from public, anon, authenticated;
revoke all on function presisi7_private.wib_date() from public, anon, authenticated;
revoke all on function presisi7_private.wib_time() from public, anon, authenticated;
