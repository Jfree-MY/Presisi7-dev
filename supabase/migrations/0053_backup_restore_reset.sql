-- Presisi7 | Migration 0053
-- Backup, pemulihan, dan reset data aplikasi dari dalam aplikasi.
--
-- Backup berisi data operasional sekolah (tahun ajaran, kelas, siswa,
-- pendaftaran, jadwal, kalender, pengajuan, kehadiran, event kehadiran, token
-- QR, dan pengaturan sekolah). Akun, perangkat, notifikasi, dan audit TIDAK
-- ikut dibackup: perangkat menyimpan hash rahasia, akun dikelola lewat auth,
-- notifikasi bersifat sementara, dan audit append-only.
--
-- Pemulihan mengganti seluruh data operasional dengan isi backup, tetapi
-- mempertahankan akun, perangkat yang sudah dipasangkan, dan riwayat audit.
-- Reset menghapus seluruh data operasional termasuk audit, perangkat, serta
-- akun non-admin. Akun dengan role admin dipertahankan agar sekolah tetap
-- dapat masuk dan memulihkan data.

-- ---------------------------------------------------------------------------
-- Referensi data yang tidak ikut dibackup (akun, perangkat) dinetralkan agar
-- backup dari instance lain tetap dapat dipulihkan tanpa melanggar foreign key.
-- ---------------------------------------------------------------------------
create or replace function presisi7_private.sanitize_references(
  p_rows jsonb,
  p_profile_keys text[],
  p_device_keys text[] default '{}'::text[]
)
returns jsonb
language sql
stable
set search_path = pg_catalog, public
as $$
  select coalesce(
    jsonb_agg(
      (
        select jsonb_object_agg(
          kv.key,
          case
            when kv.key = any (p_profile_keys) and jsonb_typeof(kv.value) = 'string' then
              case
                when exists (select 1 from public.profiles p where p.id = (kv.value #>> '{}')::uuid)
                  then kv.value
                else 'null'::jsonb
              end
            when kv.key = any (p_device_keys) and jsonb_typeof(kv.value) = 'string' then
              case
                when exists (select 1 from public.devices d where d.id = (kv.value #>> '{}')::uuid)
                  then kv.value
                else 'null'::jsonb
              end
            else kv.value
          end
        )
        from jsonb_each(e.value) as kv
      )
      order by e.ordinality
    ),
    '[]'::jsonb
  )
  from jsonb_array_elements(coalesce(p_rows, '[]'::jsonb)) with ordinality as e(value, ordinality);
$$;

revoke all on function presisi7_private.sanitize_references(jsonb, text[], text[]) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Notifikasi dimatikan saat pemulihan agar trigger pengajuan tidak membuat
-- notifikasi palsu untuk data lama.
-- ---------------------------------------------------------------------------
create or replace function presisi7_private.notify_user(
  p_recipient_id uuid,
  p_type text,
  p_title text,
  p_body text default null,
  p_link text default null,
  p_metadata jsonb default '{}'::jsonb
)
returns uuid
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_id uuid;
begin
  if coalesce(current_setting('presisi7.suppress_notify', true), '') = 'on' then
    return null;
  end if;

  insert into public.notifications (recipient_id, type, title, body, link, metadata)
  values (p_recipient_id, p_type, p_title, p_body, p_link, coalesce(p_metadata, '{}'::jsonb))
  returning id into v_id;

  return v_id;
end;
$$;

revoke all on function presisi7_private.notify_user(uuid, text, text, text, text, jsonb) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Mengosongkan data operasional. Dipakai oleh pemulihan (tanpa audit) dan
-- reset (dengan audit). Akun, perangkat, dan pengaturan tidak disentuh.
-- ---------------------------------------------------------------------------
create or replace function presisi7_private.purge_school_data(p_purge_audit boolean default false)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_counts jsonb;
begin
  perform set_config('presisi7.allow_purge', 'on', true);

  select jsonb_build_object(
    'academic_years', (select count(*) from public.academic_years),
    'classes', (select count(*) from public.classes),
    'students', (select count(*) from public.students),
    'student_enrollments', (select count(*) from public.student_enrollments),
    'schedules', (select count(*) from public.schedules),
    'school_calendar', (select count(*) from public.school_calendar),
    'attendance_requests', (select count(*) from public.attendance_requests),
    'attendance', (select count(*) from public.attendance),
    'attendance_events', (select count(*) from public.attendance_events),
    'qr_tokens', (select count(*) from public.qr_tokens),
    'notifications', (select count(*) from public.notifications),
    'audit_logs', (select count(*) from public.audit_logs)
  ) into v_counts;

  -- Supabase memuat library `safeupdate` pada koneksi aplikasi, sehingga semua
  -- DELETE/UPDATE wajib punya klausa WHERE, termasuk di dalam security definer.
  delete from public.attendance_events where true;
  delete from public.attendance where true;
  delete from public.attendance_requests where true;
  delete from public.school_calendar where true;
  delete from public.schedules where true;
  delete from public.student_enrollments where true;
  delete from public.qr_tokens where true;
  delete from public.notifications where true;
  delete from public.students where true;
  delete from public.classes where true;
  delete from public.academic_years where true;

  if p_purge_audit then
    delete from public.audit_logs where true;
  end if;

  return v_counts;
end;
$$;

revoke all on function presisi7_private.purge_school_data(boolean) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Ringkasan data untuk halaman Backup & reset.
-- ---------------------------------------------------------------------------
create or replace function public.rpc_backup_summary()
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_uid uuid := (select auth.uid());
  v_role public.app_role;
  v_correlation_id uuid := gen_random_uuid();
  v_settings public.school_settings%rowtype;
begin
  if v_uid is null then
    return presisi7_private.response(false, 'UNAUTHENTICATED', 'Sesi tidak valid.', '{}'::jsonb, v_correlation_id);
  end if;

  v_role := public.get_my_role();
  if v_role is distinct from 'admin' then
    return presisi7_private.response(false, 'FORBIDDEN', 'Hanya Admin yang dapat mengelola backup dan reset data.', '{}'::jsonb, v_correlation_id);
  end if;

  select * into v_settings from public.school_settings where id = 1;

  return presisi7_private.response(
    true,
    'BACKUP_SUMMARY',
    'Ringkasan data dimuat.',
    jsonb_build_object(
      'school_name', coalesce(v_settings.school_name, 'Sekolah'),
      'generated_at', to_char(clock_timestamp() at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
      'counts', jsonb_build_object(
        'academic_years', (select count(*) from public.academic_years),
        'classes', (select count(*) from public.classes),
        'students', (select count(*) from public.students),
        'active_students', (select count(*) from public.students where is_active),
        'schedules', (select count(*) from public.schedules),
        'attendance', (select count(*) from public.attendance),
        'attendance_requests', (select count(*) from public.attendance_requests),
        'devices', (select count(*) from public.devices),
        'staff_accounts', (select count(*) from public.profiles where role <> 'admin'),
        'admin_accounts', (select count(*) from public.profiles where role = 'admin')
      )
    ),
    v_correlation_id
  );
end;
$$;

revoke all on function public.rpc_backup_summary() from public, anon;
grant execute on function public.rpc_backup_summary() to authenticated;

-- ---------------------------------------------------------------------------
-- Membuat snapshot backup.
-- ---------------------------------------------------------------------------
create or replace function public.rpc_create_backup()
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_uid uuid := (select auth.uid());
  v_role public.app_role;
  v_correlation_id uuid := gen_random_uuid();
  v_settings public.school_settings%rowtype;
  v_tables jsonb;
  v_counts jsonb;
begin
  if v_uid is null then
    return presisi7_private.response(false, 'UNAUTHENTICATED', 'Sesi tidak valid.', '{}'::jsonb, v_correlation_id);
  end if;

  v_role := public.get_my_role();
  if v_role is distinct from 'admin' then
    return presisi7_private.response(false, 'FORBIDDEN', 'Hanya Admin yang dapat membuat backup data.', '{}'::jsonb, v_correlation_id);
  end if;

  select * into v_settings from public.school_settings where id = 1;

  v_tables := jsonb_build_object(
    'academic_years', coalesce((
      select jsonb_agg(to_jsonb(t) order by t.start_date, t.created_at)
      from public.academic_years t
    ), '[]'::jsonb),
    'classes', coalesce((
      select jsonb_agg(to_jsonb(t) order by t.academic_year_id, t.grade_level, t.name)
      from public.classes t
    ), '[]'::jsonb),
    'students', coalesce((
      select jsonb_agg(to_jsonb(t) order by t.nis)
      from public.students t
    ), '[]'::jsonb),
    'student_enrollments', coalesce((
      select jsonb_agg(to_jsonb(t) order by t.class_id, t.student_id, t.effective_from)
      from public.student_enrollments t
    ), '[]'::jsonb),
    'schedules', coalesce((
      select jsonb_agg(to_jsonb(t) order by t.day_of_week, t.class_id)
      from public.schedules t
    ), '[]'::jsonb),
    'school_calendar', coalesce((
      select jsonb_agg(to_jsonb(t) order by t.calendar_date)
      from public.school_calendar t
    ), '[]'::jsonb),
    'attendance_requests', coalesce((
      select jsonb_agg(to_jsonb(t) order by t.created_at)
      from public.attendance_requests t
    ), '[]'::jsonb),
    'attendance', coalesce((
      select jsonb_agg(to_jsonb(t) order by t.attendance_date, t.student_id)
      from public.attendance t
    ), '[]'::jsonb),
    'attendance_events', coalesce((
      select jsonb_agg(to_jsonb(t) order by t.recorded_at)
      from public.attendance_events t
    ), '[]'::jsonb),
    'qr_tokens', coalesce((
      select jsonb_agg(to_jsonb(t) order by t.issued_at)
      from public.qr_tokens t
    ), '[]'::jsonb)
  );

  v_counts := jsonb_build_object(
    'academic_years', jsonb_array_length(v_tables->'academic_years'),
    'classes', jsonb_array_length(v_tables->'classes'),
    'students', jsonb_array_length(v_tables->'students'),
    'student_enrollments', jsonb_array_length(v_tables->'student_enrollments'),
    'schedules', jsonb_array_length(v_tables->'schedules'),
    'school_calendar', jsonb_array_length(v_tables->'school_calendar'),
    'attendance_requests', jsonb_array_length(v_tables->'attendance_requests'),
    'attendance', jsonb_array_length(v_tables->'attendance'),
    'attendance_events', jsonb_array_length(v_tables->'attendance_events'),
    'qr_tokens', jsonb_array_length(v_tables->'qr_tokens')
  );

  return presisi7_private.response(
    true,
    'BACKUP_CREATED',
    'Backup data siap diunduh.',
    jsonb_build_object(
      'schema', 'presisi7-backup',
      'version', 1,
      'created_at', to_char(clock_timestamp() at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
      'school_name', coalesce(v_settings.school_name, 'Sekolah'),
      'settings', to_jsonb(v_settings),
      'tables', v_tables,
      'counts', v_counts,
      'excluded_tables', jsonb_build_array('profiles', 'devices', 'notifications', 'audit_logs')
    ),
    v_correlation_id
  );
end;
$$;

revoke all on function public.rpc_create_backup() from public, anon;
grant execute on function public.rpc_create_backup() to authenticated;

-- ---------------------------------------------------------------------------
-- Memulihkan data dari snapshot backup.
-- ---------------------------------------------------------------------------
create or replace function public.rpc_restore_backup(
  p_payload jsonb,
  p_reason text,
  p_idempotency_key uuid default gen_random_uuid()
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
  v_reason text := trim(coalesce(p_reason, ''));
  v_tables jsonb;
  v_fingerprint text;
  v_idem jsonb;
  v_stored jsonb;
  v_counts jsonb;
  v_table text;
  v_requests jsonb;
  v_reopened integer := 0;
  v_required text[] := array[
    'academic_years',
    'classes',
    'students',
    'student_enrollments',
    'schedules',
    'school_calendar',
    'attendance_requests',
    'attendance',
    'attendance_events',
    'qr_tokens'
  ];
begin
  if v_uid is null then
    return presisi7_private.response(false, 'UNAUTHENTICATED', 'Sesi tidak valid.', '{}'::jsonb, v_correlation_id);
  end if;

  v_role := public.get_my_role();
  if v_role is distinct from 'admin' then
    return presisi7_private.response(false, 'FORBIDDEN', 'Hanya Admin yang dapat memulihkan data.', '{}'::jsonb, v_correlation_id);
  end if;

  if char_length(v_reason) < 5 then
    return presisi7_private.response(false, 'VALIDATION_ERROR', 'Alasan minimal 5 karakter wajib diisi.', '{}'::jsonb, v_correlation_id);
  end if;

  if p_payload is null
     or jsonb_typeof(p_payload) <> 'object'
     or p_payload->>'schema' is distinct from 'presisi7-backup' then
    return presisi7_private.response(false, 'VALIDATION_ERROR', 'Berkas backup tidak dikenali.', '{}'::jsonb, v_correlation_id);
  end if;

  if coalesce((p_payload->>'version')::integer, 0) <> 1 then
    return presisi7_private.response(false, 'VALIDATION_ERROR', 'Versi backup tidak didukung aplikasi ini.', '{}'::jsonb, v_correlation_id);
  end if;

  v_tables := p_payload->'tables';
  if v_tables is null or jsonb_typeof(v_tables) <> 'object' then
    return presisi7_private.response(false, 'VALIDATION_ERROR', 'Backup tidak memuat data tabel.', '{}'::jsonb, v_correlation_id);
  end if;

  foreach v_table in array v_required loop
    if v_tables->v_table is null then
      v_tables := v_tables || jsonb_build_object(v_table, '[]'::jsonb);
    elsif jsonb_typeof(v_tables->v_table) <> 'array' then
      return presisi7_private.response(false, 'VALIDATION_ERROR', 'Isi tabel ' || v_table || ' pada backup tidak valid.', '{}'::jsonb, v_correlation_id);
    end if;
  end loop;

  v_fingerprint := presisi7_private.fingerprint(array['restore_backup', md5(p_payload::text), v_reason]);
  v_idem := presisi7_private.check_idempotent(p_idempotency_key, 'restore_backup', v_fingerprint);
  if v_idem is not null then
    if v_idem->>'status' = 'conflict' then
      return presisi7_private.response(false, 'IDEMPOTENCY_CONFLICT', 'Idempotency key sudah dipakai untuk permintaan berbeda.', '{}'::jsonb, v_correlation_id);
    end if;
    if v_idem->'response' is null then
      return presisi7_private.response(false, 'CONFLICT', 'Permintaan dengan idempotency key ini masih diproses.', '{}'::jsonb, v_correlation_id);
    end if;
    return jsonb_set(v_idem->'response', '{data}', coalesce(v_idem->'response'->'data', '{}'::jsonb) || jsonb_build_object('replayed', true), true);
  end if;

  v_idem := presisi7_private.claim_idempotent(p_idempotency_key, 'restore_backup', v_fingerprint);
  if v_idem->>'status' = 'conflict' then
    return presisi7_private.response(false, 'IDEMPOTENCY_CONFLICT', 'Idempotency key sudah dipakai untuk permintaan berbeda.', '{}'::jsonb, v_correlation_id);
  end if;
  if v_idem->>'status' = 'replay' then
    if v_idem->>'response' is null then
      return presisi7_private.response(false, 'CONFLICT', 'Permintaan dengan idempotency key ini masih diproses.', '{}'::jsonb, v_correlation_id);
    end if;
    return jsonb_set(v_idem->'response', '{data}', coalesce(v_idem->'response'->'data', '{}'::jsonb) || jsonb_build_object('replayed', true), true);
  end if;

  begin
    perform set_config('presisi7.allow_purge', 'on', true);
    perform set_config('presisi7.suppress_notify', 'on', true);

    perform presisi7_private.purge_school_data(false);

    insert into public.academic_years
    select * from jsonb_populate_recordset(null::public.academic_years, v_tables->'academic_years');

    insert into public.classes
    select * from jsonb_populate_recordset(
      null::public.classes,
      presisi7_private.sanitize_references(v_tables->'classes', array['homeroom_teacher_id'])
    );

    insert into public.students
    select * from jsonb_populate_recordset(
      null::public.students,
      presisi7_private.sanitize_references(v_tables->'students', array['user_id'])
    );

    insert into public.student_enrollments
    select * from jsonb_populate_recordset(null::public.student_enrollments, v_tables->'student_enrollments');

    insert into public.schedules
    select * from jsonb_populate_recordset(null::public.schedules, v_tables->'schedules');

    insert into public.school_calendar
    select * from jsonb_populate_recordset(
      null::public.school_calendar,
      presisi7_private.sanitize_references(v_tables->'school_calendar', array['created_by'])
    );

    v_requests := presisi7_private.sanitize_references(
      v_tables->'attendance_requests',
      array['submitted_by', 'reviewed_by']
    );

    -- Akun peninjau yang tidak lagi ada tidak dapat dipulihkan (akun tidak
    -- termasuk backup). Pengajuan yang sudah diputuskan dikembalikan ke status
    -- menunggu agar konsisten dengan constraint, bukan mengarang peninjau.
    select count(*) into v_reopened
    from jsonb_array_elements(v_requests) as r
    where r->'reviewed_by' = 'null'::jsonb
      and coalesce(r->>'status', 'pending') <> 'pending';

    v_requests := (
      select coalesce(jsonb_agg(
        case
          when r->'reviewed_by' = 'null'::jsonb and coalesce(r->>'status', 'pending') <> 'pending' then
            r || jsonb_build_object(
              'status', 'pending',
              'reviewed_by', null,
              'reviewed_at', null
            )
          else r
        end
      ), '[]'::jsonb)
      from jsonb_array_elements(v_requests) as r
    );

    insert into public.attendance_requests
    select * from jsonb_populate_recordset(null::public.attendance_requests, v_requests);

    insert into public.attendance
    select * from jsonb_populate_recordset(null::public.attendance, v_tables->'attendance');

    insert into public.attendance_events
    select * from jsonb_populate_recordset(
      null::public.attendance_events,
      presisi7_private.sanitize_references(v_tables->'attendance_events', array['actor_id'], array['device_id'])
    );

    insert into public.qr_tokens
    select * from jsonb_populate_recordset(
      null::public.qr_tokens,
      presisi7_private.sanitize_references(v_tables->'qr_tokens', array['issued_by', 'revoked_by'])
    );

    update public.school_settings s
    set school_name = coalesce(x.school_name, s.school_name),
        school_level = coalesce(x.school_level, s.school_level),
        school_address = case
          when coalesce(p_payload->'settings', '{}'::jsonb) ? 'school_address' then x.school_address
          else s.school_address
        end,
        logo_url = case
          when coalesce(p_payload->'settings', '{}'::jsonb) ? 'logo_url' then x.logo_url
          else s.logo_url
        end,
        theme_color = coalesce(x.theme_color, s.theme_color),
        default_alpa_cutoff_time = coalesce(x.default_alpa_cutoff_time, s.default_alpa_cutoff_time),
        require_checkout_scan = coalesce(x.require_checkout_scan, s.require_checkout_scan),
        allow_student_leave_request = coalesce(x.allow_student_leave_request, s.allow_student_leave_request),
        attendance_formula = coalesce(x.attendance_formula, s.attendance_formula),
        policy_version = s.policy_version + 1
    from jsonb_populate_record(
      null::public.school_settings,
      coalesce(p_payload->'settings', '{}'::jsonb)
    ) x
    where s.id = 1;

    v_counts := jsonb_build_object(
      'academic_years', (select count(*) from public.academic_years),
      'classes', (select count(*) from public.classes),
      'students', (select count(*) from public.students),
      'student_enrollments', (select count(*) from public.student_enrollments),
      'schedules', (select count(*) from public.schedules),
      'school_calendar', (select count(*) from public.school_calendar),
      'attendance_requests', (select count(*) from public.attendance_requests),
      'attendance', (select count(*) from public.attendance),
      'attendance_events', (select count(*) from public.attendance_events),
      'qr_tokens', (select count(*) from public.qr_tokens)
    );

    perform presisi7_private.write_audit(
      v_uid,
      'data.restore',
      'system',
      null,
      null,
      jsonb_build_object(
        'backup_created_at', p_payload->>'created_at',
        'backup_school_name', p_payload->>'school_name',
        'restored', v_counts,
        'reopened_requests', v_reopened
      ),
      v_reason,
      v_correlation_id
    );
  exception
    when others then
      delete from presisi7_private.idempotency_keys where key = p_idempotency_key;
      return presisi7_private.response(
        false,
        'RESTORE_FAILED',
        'Backup gagal dipulihkan. Data lama tidak diubah. ' || sqlerrm,
        '{}'::jsonb,
        v_correlation_id
      );
  end;

  v_stored := presisi7_private.response(
    true,
    'BACKUP_RESTORED',
    'Data backup berhasil dipulihkan.',
    jsonb_build_object('restored', v_counts, 'reopened_requests', v_reopened, 'replayed', false),
    v_correlation_id
  );

  perform presisi7_private.finish_idempotent(p_idempotency_key, v_stored);
  return v_stored;
end;
$$;

revoke all on function public.rpc_restore_backup(jsonb, text, uuid) from public, anon;
grant execute on function public.rpc_restore_backup(jsonb, text, uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- Reset data aplikasi. Akun admin dipertahankan.
-- ---------------------------------------------------------------------------
create or replace function public.rpc_reset_app_data(
  p_reason text,
  p_confirmation text,
  p_idempotency_key uuid default gen_random_uuid()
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
  v_reason text := trim(coalesce(p_reason, ''));
  v_confirmation text := upper(trim(coalesce(p_confirmation, '')));
  v_fingerprint text;
  v_idem jsonb;
  v_stored jsonb;
  v_deleted jsonb;
  v_devices integer := 0;
  v_accounts integer := 0;
  v_admin_accounts integer := 0;
begin
  if v_uid is null then
    return presisi7_private.response(false, 'UNAUTHENTICATED', 'Sesi tidak valid.', '{}'::jsonb, v_correlation_id);
  end if;

  v_role := public.get_my_role();
  if v_role is distinct from 'admin' then
    return presisi7_private.response(false, 'FORBIDDEN', 'Hanya Admin yang dapat mereset data aplikasi.', '{}'::jsonb, v_correlation_id);
  end if;

  if v_confirmation <> 'HAPUS SEMUA DATA' then
    return presisi7_private.response(false, 'VALIDATION_ERROR', 'Ketik HAPUS SEMUA DATA untuk melanjutkan.', '{}'::jsonb, v_correlation_id);
  end if;

  if char_length(v_reason) < 5 then
    return presisi7_private.response(false, 'VALIDATION_ERROR', 'Alasan minimal 5 karakter wajib diisi.', '{}'::jsonb, v_correlation_id);
  end if;

  v_fingerprint := presisi7_private.fingerprint(array['reset_app_data', v_reason, v_confirmation]);
  v_idem := presisi7_private.check_idempotent(p_idempotency_key, 'reset_app_data', v_fingerprint);
  if v_idem is not null then
    if v_idem->>'status' = 'conflict' then
      return presisi7_private.response(false, 'IDEMPOTENCY_CONFLICT', 'Idempotency key sudah dipakai untuk permintaan berbeda.', '{}'::jsonb, v_correlation_id);
    end if;
    if v_idem->'response' is null then
      return presisi7_private.response(false, 'CONFLICT', 'Permintaan dengan idempotency key ini masih diproses.', '{}'::jsonb, v_correlation_id);
    end if;
    return jsonb_set(v_idem->'response', '{data}', coalesce(v_idem->'response'->'data', '{}'::jsonb) || jsonb_build_object('replayed', true), true);
  end if;

  v_idem := presisi7_private.claim_idempotent(p_idempotency_key, 'reset_app_data', v_fingerprint);
  if v_idem->>'status' = 'conflict' then
    return presisi7_private.response(false, 'IDEMPOTENCY_CONFLICT', 'Idempotency key sudah dipakai untuk permintaan berbeda.', '{}'::jsonb, v_correlation_id);
  end if;
  if v_idem->>'status' = 'replay' then
    if v_idem->>'response' is null then
      return presisi7_private.response(false, 'CONFLICT', 'Permintaan dengan idempotency key ini masih diproses.', '{}'::jsonb, v_correlation_id);
    end if;
    return jsonb_set(v_idem->'response', '{data}', coalesce(v_idem->'response'->'data', '{}'::jsonb) || jsonb_build_object('replayed', true), true);
  end if;

  begin
    perform set_config('presisi7.allow_purge', 'on', true);
    perform set_config('presisi7.suppress_notify', 'on', true);

    select count(*) into v_devices from public.devices;
    select count(*) into v_accounts from auth.users u
    where not exists (
      select 1 from public.profiles p where p.id = u.id and p.role = 'admin'
    );

    v_deleted := presisi7_private.purge_school_data(true);

    delete from presisi7_private.device_pairings where true;
    delete from public.devices where true;
    v_deleted := v_deleted || jsonb_build_object('devices', v_devices);

    delete from public.profiles where role <> 'admin';
    delete from auth.users u
    where not exists (
      select 1 from public.profiles p where p.id = u.id and p.role = 'admin'
    );

    select count(*) into v_admin_accounts from public.profiles where role = 'admin';

    v_deleted := v_deleted || jsonb_build_object(
      'accounts', v_accounts,
      'admin_accounts_kept', v_admin_accounts
    );

    perform presisi7_private.write_audit(
      v_uid,
      'data.reset',
      'system',
      null,
      null,
      jsonb_build_object('deleted', v_deleted),
      v_reason,
      v_correlation_id
    );
  exception
    when others then
      delete from presisi7_private.idempotency_keys where key = p_idempotency_key;
      return presisi7_private.response(
        false,
        'RESET_FAILED',
        'Reset data gagal dan dibatalkan. ' || sqlerrm,
        '{}'::jsonb,
        v_correlation_id
      );
  end;

  v_stored := presisi7_private.response(
    true,
    'DATA_RESET',
    'Seluruh data aplikasi dihapus. Akun admin dipertahankan.',
    jsonb_build_object('deleted', v_deleted, 'replayed', false),
    v_correlation_id
  );

  perform presisi7_private.finish_idempotent(p_idempotency_key, v_stored);
  return v_stored;
end;
$$;

revoke all on function public.rpc_reset_app_data(text, text, uuid) from public, anon;
grant execute on function public.rpc_reset_app_data(text, text, uuid) to authenticated;
