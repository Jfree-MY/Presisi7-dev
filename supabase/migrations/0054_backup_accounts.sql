-- Presisi7 | Migration 0054
-- Backup dan pemulihan akun login.
--
-- Backup versi sebelumnya hanya memuat data operasional, sehingga setelah reset
-- akun siswa, guru, dan TU tidak dapat dipulihkan. Migration ini menambahkan
-- akun ke dalam backup: email, hash kata sandi bcrypt, status konfirmasi, dan
-- profil (nama, peran, status aktif, wajib ganti kata sandi).
--
-- Hash kata sandi disalin apa adanya agar kata sandi lama tetap berlaku setelah
-- pemulihan. Berkas backup karena itu harus diperlakukan sebagai data rahasia.
-- Akun yang sudah ada tidak ditimpa kata sandinya; hanya profilnya yang
-- diselaraskan. Akun dengan email yang bentrok dilewati dan dilaporkan.

-- ---------------------------------------------------------------------------
-- Ringkasan data: tambahkan jumlah akun siswa.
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
        'accounts', (select count(*) from public.profiles),
        'student_accounts', (select count(*) from public.profiles where role = 'siswa'),
        'staff_accounts', (select count(*) from public.profiles where role not in ('admin', 'siswa')),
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
-- Snapshot backup dengan akun login.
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
  v_accounts jsonb;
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

  v_accounts := coalesce((
    select jsonb_agg(
      jsonb_build_object(
        'id', u.id,
        'email', u.email,
        'encrypted_password', u.encrypted_password,
        'email_confirmed_at', u.email_confirmed_at,
        'created_at', u.created_at,
        'updated_at', u.updated_at,
        'raw_app_meta_data', u.raw_app_meta_data,
        'raw_user_meta_data', u.raw_user_meta_data,
        'profile', jsonb_build_object(
          'full_name', p.full_name,
          'role', p.role,
          'is_active', p.is_active,
          'must_change_password', p.must_change_password
        )
      )
      order by u.created_at
    )
    from auth.users u
    join public.profiles p on p.id = u.id
    where u.deleted_at is null
  ), '[]'::jsonb);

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
    'qr_tokens', jsonb_array_length(v_tables->'qr_tokens'),
    'accounts', jsonb_array_length(v_accounts),
    'student_accounts', (
      select count(*) from auth.users u
      join public.profiles p on p.id = u.id
      where p.role = 'siswa' and u.deleted_at is null
    ),
    'staff_accounts', (
      select count(*) from auth.users u
      join public.profiles p on p.id = u.id
      where p.role not in ('admin', 'siswa') and u.deleted_at is null
    )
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
      'accounts', v_accounts,
      'counts', v_counts,
      'excluded_tables', jsonb_build_array('devices', 'notifications', 'audit_logs')
    ),
    v_correlation_id
  );
end;
$$;

revoke all on function public.rpc_create_backup() from public, anon;
grant execute on function public.rpc_create_backup() to authenticated;

-- ---------------------------------------------------------------------------
-- Pemulihan data dan akun dari snapshot backup.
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
  v_accounts jsonb;
  v_account jsonb;
  v_account_id uuid;
  v_account_email text;
  v_account_password text;
  v_account_role public.app_role;
  v_accounts_restored integer := 0;
  v_accounts_existing integer := 0;
  v_accounts_skipped integer := 0;
  v_account_was_existing boolean;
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

  v_accounts := coalesce(p_payload->'accounts', '[]'::jsonb);
  if jsonb_typeof(v_accounts) <> 'array' then
    return presisi7_private.response(false, 'VALIDATION_ERROR', 'Data akun pada backup tidak valid.', '{}'::jsonb, v_correlation_id);
  end if;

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

    -- Akun dipulihkan lebih dulu agar referensi siswa, wali kelas, pengaju,
    -- dan peninjau pada data operasional tetap valid.
    for v_account in select value from jsonb_array_elements(v_accounts)
    loop
      begin
        v_account_id := nullif(v_account->>'id', '')::uuid;
        v_account_email := lower(trim(coalesce(v_account->>'email', '')));
        v_account_password := nullif(v_account->>'encrypted_password', '');

        if v_account_id is null or v_account_email = '' or v_account_password is null then
          v_accounts_skipped := v_accounts_skipped + 1;
          continue;
        end if;

        if exists (
          select 1 from auth.users u
          where u.email = v_account_email and u.id <> v_account_id
        ) then
          v_accounts_skipped := v_accounts_skipped + 1;
          continue;
        end if;

        if exists (select 1 from auth.users u where u.id = v_account_id) then
          v_account_was_existing := true;
        else
          v_account_was_existing := false;
          insert into auth.users (
            instance_id,
            id,
            aud,
            role,
            email,
            encrypted_password,
            email_confirmed_at,
            created_at,
            updated_at,
            raw_app_meta_data,
            raw_user_meta_data,
            is_sso_user,
            is_anonymous,
            confirmation_token,
            recovery_token,
            email_change_token_new,
            email_change
          )
          values (
            '00000000-0000-0000-0000-000000000000',
            v_account_id,
            'authenticated',
            'authenticated',
            v_account_email,
            v_account_password,
            coalesce((v_account->>'email_confirmed_at')::timestamptz, now()),
            coalesce((v_account->>'created_at')::timestamptz, now()),
            now(),
            '{"provider":"email","providers":["email"]}'::jsonb,
            case
              when jsonb_typeof(v_account->'raw_user_meta_data') = 'object' then v_account->'raw_user_meta_data'
              else '{}'::jsonb
            end,
            false,
            false,
            '',
            '',
            '',
            ''
          );
        end if;

        insert into auth.identities (
          id,
          provider_id,
          user_id,
          identity_data,
          provider,
          last_sign_in_at,
          created_at,
          updated_at
        )
        select
          gen_random_uuid(),
          v_account_id::text,
          v_account_id,
          jsonb_build_object(
            'sub', v_account_id::text,
            'email', v_account_email,
            'email_verified', true,
            'phone_verified', false
          ),
          'email',
          null,
          now(),
          now()
        where not exists (
          select 1 from auth.identities i
          where i.user_id = v_account_id and i.provider = 'email'
        );

        v_account_role := coalesce(
          nullif(v_account->'profile'->>'role', '')::public.app_role,
          'siswa'
        );

        insert into public.profiles as p (
          id,
          full_name,
          role,
          is_active,
          must_change_password,
          created_at,
          updated_at
        )
        values (
          v_account_id,
          coalesce(
            nullif(trim(v_account->'profile'->>'full_name'), ''),
            split_part(v_account_email, '@', 1)
          ),
          v_account_role,
          coalesce((v_account->'profile'->>'is_active')::boolean, true),
          coalesce((v_account->'profile'->>'must_change_password')::boolean, false),
          now(),
          now()
        )
        on conflict (id) do update
        set full_name = excluded.full_name,
            role = case
              when p.id = v_uid then 'admin'::public.app_role
              else excluded.role
            end,
            is_active = case
              when p.id = v_uid then true
              else excluded.is_active
            end,
            must_change_password = excluded.must_change_password,
            updated_at = now();

        if v_account_was_existing then
          v_accounts_existing := v_accounts_existing + 1;
        else
          v_accounts_restored := v_accounts_restored + 1;
        end if;
      exception
        when others then
          -- Satu akun yang tidak valid tidak boleh menggagalkan seluruh backup.
          v_accounts_skipped := v_accounts_skipped + 1;
      end;
    end loop;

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

    -- Akun peninjau yang tidak ada tidak dapat dipulihkan. Pengajuan yang sudah
    -- diputuskan dikembalikan ke status menunggu agar konsisten dengan constraint.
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
      'qr_tokens', (select count(*) from public.qr_tokens),
      'accounts', (select count(*) from public.profiles)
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
        'reopened_requests', v_reopened,
        'accounts_restored', v_accounts_restored,
        'accounts_existing', v_accounts_existing,
        'accounts_skipped', v_accounts_skipped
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
    jsonb_build_object(
      'restored', v_counts,
      'reopened_requests', v_reopened,
      'accounts_restored', v_accounts_restored,
      'accounts_existing', v_accounts_existing,
      'accounts_skipped', v_accounts_skipped,
      'replayed', false
    ),
    v_correlation_id
  );

  perform presisi7_private.finish_idempotent(p_idempotency_key, v_stored);
  return v_stored;
end;
$$;

revoke all on function public.rpc_restore_backup(jsonb, text, uuid) from public, anon;
grant execute on function public.rpc_restore_backup(jsonb, text, uuid) to authenticated;
