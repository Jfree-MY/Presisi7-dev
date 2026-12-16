-- Presisi7 | Migration 0067
-- Siswa yang sudah check-in tetapi tidak melakukan scan pulang sampai batas
-- akhir jam pulang dianggap bolos, bukan tetap hadir. Siswa yang sama sekali
-- tidak melakukan scan tetap dicatat alpa. Setiap catatan alpa atau bolos
-- yang baru dibuat mengirim notifikasi ke wali kelas.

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
  v_attendance public.attendance%rowtype;
  v_previous_status public.attendance_status;
  v_attendance_id uuid;
  v_cutoff time;
  v_cutoff_basis text;
  v_checkout_required boolean;
  v_total integer := 0;
  v_no_schedule integer := 0;
  v_processed integer := 0;
  v_alpa integer := 0;
  v_bolos integer := 0;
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
    v_total := v_total + 1;
    v_schedule := presisi7_private.resolve_schedule(v_enrollment.class_id, v_today);

    if v_schedule.id is null then
      v_no_schedule := v_no_schedule + 1;
      v_skipped := v_skipped + 1;
      continue;
    end if;

    v_checkout_required := v_settings.require_checkout_scan
      and v_schedule.check_out_end is not null;

    if v_checkout_required then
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

    select a.* into v_attendance
    from public.attendance a
    where a.student_id = v_enrollment.student_id
      and a.attendance_date = v_today
    for update;

    if found then
      -- Sudah check-in tetapi belum check-out sampai batas akhir jam pulang.
      -- Hanya berlaku saat scan pulang memang diwajibkan.
      if v_checkout_required
         and v_attendance.status in ('hadir', 'terlambat')
         and v_attendance.check_in_at is not null
         and v_attendance.check_out_at is null then
        v_previous_status := v_attendance.status;

        update public.attendance
        set status = 'bolos'
        where id = v_attendance.id
        returning * into v_attendance;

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
          v_attendance.id,
          v_enrollment.student_id,
          'auto_bolos',
          'system',
          gen_random_uuid(),
          v_correlation_id,
          jsonb_build_object(
            'run_id', p_run_id,
            'local_date', v_today,
            'cutoff', v_cutoff,
            'cutoff_basis', v_cutoff_basis,
            'schedule_id', v_schedule.id,
            'previous_status', v_previous_status
          )
        );

        v_bolos := v_bolos + 1;
        v_processed := v_processed + 1;
      else
        v_skipped := v_skipped + 1;
      end if;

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

    v_alpa := v_alpa + 1;
    v_processed := v_processed + 1;
  end loop;

  v_detail := jsonb_build_object(
    'run_date', v_today,
    'enrolled', v_total,
    'no_schedule', v_no_schedule,
    'processed', v_processed,
    'alpa', v_alpa,
    'bolos', v_bolos,
    'skipped', v_skipped,
    'failed', v_failed,
    'default_cutoff', v_settings.default_alpa_cutoff_time
  );

  update presisi7_private.job_runs
  set finished_at = clock_timestamp(),
      status = case
        when v_failed > 0 then 'partial'
        when v_total > 0 and v_no_schedule = v_total then 'skipped'
        else 'success'
      end,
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

-- ---------------------------------------------------------------------------
-- Notifikasi wali kelas saat siswa tercatat alpa atau bolos.
-- Hanya catatan yang baru dibuat/diubah (10 menit terakhir) yang dikirim agar
-- pemulihan backup data lama tidak membanjiri notifikasi.
-- ---------------------------------------------------------------------------
create or replace function presisi7_private.notify_absence_recorded()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public, presisi7_private
as $$
declare
  v_homeroom uuid;
  v_class_name text;
  v_student_name text;
  v_label text;
  v_reason text;
begin
  if new.status not in ('alpa', 'bolos') then
    return new;
  end if;

  if tg_op = 'UPDATE' then
    if old.status is not distinct from new.status then
      return new;
    end if;
  end if;

  if new.updated_at < clock_timestamp() - interval '10 minutes' then
    return new;
  end if;

  select c.name, p.id
    into v_class_name, v_homeroom
  from public.classes c
  join public.profiles p
    on p.id = c.homeroom_teacher_id
   and p.is_active = true
  where c.id = new.class_id;

  if v_homeroom is null then
    return new;
  end if;

  select s.full_name into v_student_name
  from public.students s
  where s.id = new.student_id;

  v_label := case when new.status = 'alpa' then 'alpa' else 'bolos' end;
  v_reason := case
    when new.status = 'alpa' then 'karena tidak melakukan scan masuk'
    else 'karena tidak melakukan scan pulang sampai batas waktu'
  end;

  perform presisi7_private.notify_user(
    v_homeroom,
    'attendance.' || new.status::text,
    case when new.status = 'alpa' then 'Siswa alpa' else 'Siswa bolos' end,
    coalesce(v_student_name, 'Siswa')
      || case when v_class_name is null then '' else ' (' || v_class_name || ')' end
      || ' tercatat ' || v_label || ' pada '
      || to_char(new.attendance_date, 'DD-MM-YYYY') || ' ' || v_reason || '.',
    '/laporan',
    jsonb_build_object(
      'attendance_id', new.id,
      'student_id', new.student_id,
      'class_id', new.class_id,
      'attendance_date', new.attendance_date,
      'status', new.status
    )
  );

  return new;
end;
$$;

revoke all on function presisi7_private.notify_absence_recorded()
  from public, anon, authenticated;

drop trigger if exists attendance_notify_absence on public.attendance;

create trigger attendance_notify_absence
after insert or update on public.attendance
for each row execute function presisi7_private.notify_absence_recorded();
