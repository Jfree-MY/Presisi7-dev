-- Presisi7 | Migration 0048
-- Alpa otomatis mengikuti batas akhir pulang jadwal efektif per kelas.
-- Job berjalan tiap jam; RPC melewati kelas yang cutoff-nya belum lewat.
-- Cutoff sekolah hanya menjadi fallback saat checkout tidak diwajibkan atau
-- jadwal tidak memiliki jam pulang.

drop function if exists public.rpc_mark_daily_alpa(uuid);

create or replace function public.rpc_mark_daily_alpa(
  p_run_id uuid default gen_random_uuid(),
  p_now timestamptz default null
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, extensions
as $$
declare
  v_correlation_id uuid := gen_random_uuid();
  v_claims jsonb;
  v_jwt_role text;
  v_now timestamptz := coalesce(p_now, clock_timestamp());
  v_today date := (v_now at time zone 'Asia/Jakarta')::date;
  v_local_time time := (v_now at time zone 'Asia/Jakarta')::time;
  v_settings public.school_settings%rowtype;
  v_day_type public.calendar_day_type;
  v_enrollment record;
  v_schedule public.schedules%rowtype;
  v_attendance_id uuid;
  v_cutoff time;
  v_cutoff_basis text;
  v_processed integer := 0;
  v_skipped integer := 0;
  v_failed integer := 0;
  v_inserted boolean := false;
  v_detail jsonb;
begin
  v_claims := nullif(current_setting('request.jwt.claims', true), '')::jsonb;
  v_jwt_role := coalesce(v_claims->>'role', '');

  if v_jwt_role <> 'service_role'
     and current_user not in ('postgres', 'supabase_admin') then
    return presisi7_private.response(false, 'FORBIDDEN', 'Job ini hanya dapat dipanggil scheduler terautentikasi.', '{}'::jsonb, v_correlation_id);
  end if;

  -- Jam simulasi hanya untuk pengujian database; jalur HTTP tidak boleh memakainya.
  if p_now is not null and v_jwt_role <> '' then
    return presisi7_private.response(false, 'FORBIDDEN', 'Parameter jam hanya tersedia untuk pengujian database.', '{}'::jsonb, v_correlation_id);
  end if;

  insert into presisi7_private.job_runs (id, job_name, run_date, status)
  values (p_run_id, 'mark_daily_alpa', v_today, 'running')
  on conflict (id) do nothing;

  get diagnostics v_inserted = row_count;

  if not v_inserted then
    return presisi7_private.response(
      true,
      'ALPA_JOB_ALREADY_RUNNING',
      'Run id ini sudah pernah diproses.',
      jsonb_build_object('run_id', p_run_id, 'run_date', v_today),
      v_correlation_id
    );
  end if;

  select ss.* into v_settings from public.school_settings ss where ss.id = 1;

  if v_settings.id is null then
    update presisi7_private.job_runs
    set finished_at = clock_timestamp(), status = 'failed', failed = 1,
        detail = jsonb_build_object('error', 'SCHOOL_SETTINGS_MISSING')
    where id = p_run_id;

    return presisi7_private.response(false, 'CONFIG_ERROR', 'Pengaturan sekolah belum tersedia.', '{}'::jsonb, v_correlation_id);
  end if;

  select cal.day_type into v_day_type
  from public.school_calendar cal
  where cal.calendar_date = v_today;

  if v_day_type in ('holiday', 'no_school') then
    update presisi7_private.job_runs
    set finished_at = clock_timestamp(), status = 'skipped',
        detail = jsonb_build_object('reason', 'NON_SCHOOL_DAY', 'day_type', v_day_type)
    where id = p_run_id;

    return presisi7_private.response(
      true,
      'ALPA_JOB_SKIPPED',
      'Hari ini bukan hari belajar; tidak ada alpa yang dibuat.',
      jsonb_build_object('run_id', p_run_id, 'run_date', v_today, 'day_type', v_day_type),
      v_correlation_id
    );
  end if;

  for v_enrollment in
    select e.student_id, e.class_id, e.academic_year_id
    from public.student_enrollments e
    join public.students s on s.id = e.student_id and s.is_active = true
    where e.effective_from <= v_today
      and (e.effective_to is null or e.effective_to >= v_today)
    order by e.class_id, e.student_id
  loop
    v_schedule := presisi7_private.resolve_schedule(v_enrollment.class_id, v_today);

    if v_schedule.id is null then
      v_failed := v_failed + 1;
      continue;
    end if;

    if v_settings.require_checkout_scan and v_schedule.check_out_end is not null then
      v_cutoff := v_schedule.check_out_end;
      v_cutoff_basis := 'check_out_end';
    else
      v_cutoff := greatest(v_settings.default_alpa_cutoff_time, v_schedule.check_in_end);
      v_cutoff_basis := 'fallback';
    end if;

    if v_local_time <= v_cutoff then
      v_skipped := v_skipped + 1;
      continue;
    end if;

    perform pg_catalog.pg_advisory_xact_lock(
      pg_catalog.hashtextextended(v_enrollment.student_id::text || ':' || v_today::text, 0)
    );

    if exists (
      select 1 from public.attendance a
      where a.student_id = v_enrollment.student_id
        and a.attendance_date = v_today
    ) then
      v_skipped := v_skipped + 1;
      continue;
    end if;

    begin
      insert into public.attendance (
        student_id,
        class_id,
        academic_year_id,
        attendance_date,
        status
      )
      values (
        v_enrollment.student_id,
        v_enrollment.class_id,
        v_enrollment.academic_year_id,
        v_today,
        'alpa'
      )
      returning id into v_attendance_id;
    exception
      when unique_violation then
        v_skipped := v_skipped + 1;
        continue;
    end;

    insert into public.attendance_events (
      attendance_id,
      student_id,
      event_type,
      source,
      idempotency_key,
      correlation_id,
      metadata
    )
    values (
      v_attendance_id,
      v_enrollment.student_id,
      'auto_alpa',
      'system',
      gen_random_uuid(),
      v_correlation_id,
      jsonb_build_object(
        'run_id', p_run_id,
        'local_date', v_today,
        'cutoff', v_cutoff,
        'cutoff_basis', v_cutoff_basis,
        'schedule_id', v_schedule.id
      )
    );

    v_processed := v_processed + 1;
  end loop;

  v_detail := jsonb_build_object(
    'run_date', v_today,
    'processed', v_processed,
    'skipped', v_skipped,
    'failed', v_failed,
    'default_cutoff', v_settings.default_alpa_cutoff_time
  );

  update presisi7_private.job_runs
  set finished_at = clock_timestamp(),
      status = case when v_failed > 0 then 'partial' else 'success' end,
      processed = v_processed,
      skipped = v_skipped,
      failed = v_failed,
      detail = v_detail
  where id = p_run_id;

  return presisi7_private.response(
    true,
    'ALPA_JOB_COMPLETED',
    'Job alpa harian selesai.',
    v_detail || jsonb_build_object('run_id', p_run_id),
    v_correlation_id
  );
end;
$$;

revoke all on function public.rpc_mark_daily_alpa(uuid, timestamptz) from public, anon, authenticated;
grant execute on function public.rpc_mark_daily_alpa(uuid, timestamptz) to service_role;

-- Jalankan tiap jam pukul :05 WIB. RPC menentukan cutoff per kelas, jadi
-- perubahan jadwal tidak memerlukan perubahan cron.
do $$
begin
  if exists (select 1 from cron.job where jobname = 'presisi7-daily-alpa') then
    perform cron.unschedule((select jobid from cron.job where jobname = 'presisi7-daily-alpa'));
  end if;
end;
$$;

select cron.schedule(
  'presisi7-daily-alpa',
  '5 * * * *',
  'select public.rpc_mark_daily_alpa();'
);
