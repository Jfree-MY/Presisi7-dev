-- Presisi7 | Migration 0061
-- Izin setengah hari.
--
-- Sebuah pengajuan dapat berlaku sehari penuh (perilaku lama) atau hanya
-- sebagian hari:
--   * late_arrival: siswa diizinkan datang terlambat sampai jam tertentu.
--     Scan masuk tetap diterima sampai jam tersebut dan tidak dihitung
--     terlambat.
--   * early_leave: siswa diizinkan pulang lebih awal mulai jam tertentu.
--     Scan pulang tetap diterima sejak jam tersebut.
--
-- Izin setengah hari hanya berlaku untuk satu tanggal dan tidak menimpa
-- kehadiran yang sudah tercatat sebagai hadir/terlambat. Catatan kehadiran
-- diberi keterangan agar terlihat di laporan harian.

do $$
begin
  create type public.request_day_part as enum ('full_day', 'late_arrival', 'early_leave');
exception
  when duplicate_object then null;
end;
$$;

alter table public.attendance_requests
  add column if not exists day_part public.request_day_part not null default 'full_day',
  add column if not exists partial_at time;

alter table public.attendance_requests
  drop constraint if exists attendance_requests_day_part_pair;

alter table public.attendance_requests
  add constraint attendance_requests_day_part_pair
  check ((day_part = 'full_day') = (partial_at is null));

alter table public.attendance_requests
  drop constraint if exists attendance_requests_day_part_single_day;

alter table public.attendance_requests
  add constraint attendance_requests_day_part_single_day
  check (day_part = 'full_day' or start_date = end_date);

create index if not exists attendance_requests_partial_lookup_idx
  on public.attendance_requests (student_id, start_date)
  where status = 'approved' and day_part <> 'full_day';

-- ---------------------------------------------------------------------------
-- Pengajuan: tambah lingkup setengah hari.
-- ---------------------------------------------------------------------------
drop function if exists public.rpc_submit_attendance_request(uuid, text, date, date, text, text, uuid);

create or replace function public.rpc_submit_attendance_request(
  p_student_id uuid,
  p_request_type text,
  p_start_date date,
  p_end_date date,
  p_reason text,
  p_attachment_path text default null,
  p_idempotency_key uuid default gen_random_uuid(),
  p_day_part text default 'full_day',
  p_partial_at time default null
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, extensions
as $$
declare
  v_uid uuid := (select auth.uid());
  v_role public.app_role;
  v_correlation_id uuid := gen_random_uuid();
  v_today date := (now() at time zone 'Asia/Jakarta')::date;
  v_request_type public.request_type;
  v_day_part public.request_day_part;
  v_partial_at time := p_partial_at;
  v_student public.students%rowtype;
  v_settings public.school_settings%rowtype;
  v_year public.academic_years%rowtype;
  v_request public.attendance_requests%rowtype;
  v_schedule public.schedules%rowtype;
  v_day_type public.calendar_day_type;
  v_class_id uuid;
  v_fingerprint text;
  v_idem jsonb;
  v_response jsonb;
begin
  if v_uid is null then
    return presisi7_private.response(false, 'UNAUTHENTICATED', 'Sesi tidak valid.', '{}'::jsonb, v_correlation_id);
  end if;

  v_role := public.get_my_role();
  if v_role is null then
    return presisi7_private.response(false, 'FORBIDDEN', 'Profil tidak aktif.', '{}'::jsonb, v_correlation_id);
  end if;

  if p_request_type is null or p_request_type not in ('izin','sakit') then
    return presisi7_private.response(false, 'VALIDATION_ERROR', 'Jenis pengajuan tidak valid.', '{}'::jsonb, v_correlation_id);
  end if;
  v_request_type := p_request_type::public.request_type;

  if p_day_part is null or lower(trim(p_day_part)) not in ('full_day','late_arrival','early_leave') then
    return presisi7_private.response(false, 'VALIDATION_ERROR', 'Lingkup waktu pengajuan tidak valid.', '{}'::jsonb, v_correlation_id);
  end if;
  v_day_part := lower(trim(p_day_part))::public.request_day_part;

  if p_student_id is null or p_start_date is null or p_end_date is null then
    return presisi7_private.response(false, 'VALIDATION_ERROR', 'Siswa dan rentang tanggal wajib diisi.', '{}'::jsonb, v_correlation_id);
  end if;

  if p_end_date < p_start_date then
    return presisi7_private.response(false, 'VALIDATION_ERROR', 'Tanggal akhir tidak boleh sebelum tanggal mulai.', '{}'::jsonb, v_correlation_id);
  end if;

  if v_request_type = 'izin' and p_end_date <> p_start_date then
    return presisi7_private.response(
      false,
      'VALIDATION_ERROR',
      'Izin hanya dapat diajukan untuk 1 hari. Gunakan jenis Sakit untuk rentang lebih dari sehari.',
      '{}'::jsonb,
      v_correlation_id
    );
  end if;

  if v_day_part = 'full_day' then
    v_partial_at := null;
  else
    if p_end_date <> p_start_date then
      return presisi7_private.response(
        false,
        'VALIDATION_ERROR',
        'Izin setengah hari hanya berlaku untuk satu tanggal.',
        '{}'::jsonb,
        v_correlation_id
      );
    end if;

    if v_partial_at is null then
      return presisi7_private.response(
        false,
        'VALIDATION_ERROR',
        case
          when v_day_part = 'late_arrival' then 'Jam datang paling lambat wajib diisi.'
          else 'Jam pulang wajib diisi.'
        end,
        '{}'::jsonb,
        v_correlation_id
      );
    end if;
  end if;

  select * into v_year from public.academic_years where is_active = true limit 1;

  if not found then
    return presisi7_private.response(false, 'VALIDATION_ERROR', 'Tahun ajaran aktif belum tersedia.', '{}'::jsonb, v_correlation_id);
  end if;

  if p_start_date < v_year.start_date or p_end_date > v_year.end_date then
    return presisi7_private.response(false, 'VALIDATION_ERROR', 'Tanggal pengajuan berada di luar tahun ajaran aktif.', '{}'::jsonb, v_correlation_id);
  end if;

  if p_reason is null or char_length(trim(p_reason)) < 5 then
    return presisi7_private.response(false, 'VALIDATION_ERROR', 'Alasan minimal 5 karakter.', '{}'::jsonb, v_correlation_id);
  end if;

  if p_attachment_path is not null then
    if char_length(p_attachment_path) > 512
       or p_attachment_path ~* '^https?://'
       or p_attachment_path like '%..%'
       or left(p_attachment_path, 1) = '/' then
      return presisi7_private.response(false, 'VALIDATION_ERROR', 'Lokasi lampiran tidak valid.', '{}'::jsonb, v_correlation_id);
    end if;
  end if;

  select s.* into v_student from public.students s where s.id = p_student_id;

  if not found or v_student.is_active = false then
    return presisi7_private.response(false, 'NOT_FOUND', 'Siswa tidak ditemukan atau tidak aktif.', '{}'::jsonb, v_correlation_id);
  end if;

  if v_role = 'siswa' then
    if not public.is_own_student(v_student.id) then
      return presisi7_private.response(false, 'FORBIDDEN', 'Anda hanya dapat mengajukan untuk diri sendiri.', '{}'::jsonb, v_correlation_id);
    end if;

    select ss.* into v_settings from public.school_settings ss where ss.id = 1;
    if v_settings.id is null or v_settings.allow_student_leave_request = false then
      return presisi7_private.response(false, 'FORBIDDEN', 'Fitur pengajuan mandiri siswa tidak diaktifkan.', '{}'::jsonb, v_correlation_id);
    end if;

    if v_request_type = 'izin' then
      if p_start_date < v_today or p_start_date > v_today + 7 then
        return presisi7_private.response(
          false,
          'VALIDATION_ERROR',
          'Izin siswa dapat diajukan untuk hari ini sampai 7 hari ke depan.',
          '{}'::jsonb,
          v_correlation_id
        );
      end if;
    elsif p_start_date > v_today then
      return presisi7_private.response(
        false,
        'VALIDATION_ERROR',
        'Pengajuan sakit tidak dapat dimulai pada tanggal yang akan datang.',
        '{}'::jsonb,
        v_correlation_id
      );
    end if;
  elsif v_role = 'wali_kelas' then
    if not public.is_homeroom_student(v_student.id) then
      return presisi7_private.response(false, 'FORBIDDEN', 'Siswa bukan anggota kelas binaan Anda.', '{}'::jsonb, v_correlation_id);
    end if;
  elsif v_role not in ('admin', 'petugas_tu') then
    return presisi7_private.response(false, 'FORBIDDEN', 'Anda tidak berwenang mengajukan izin/sakit.', '{}'::jsonb, v_correlation_id);
  end if;

  -- Izin setengah hari harus masuk akal terhadap jadwal efektif hari itu.
  if v_day_part <> 'full_day' then
    select cal.day_type into v_day_type
    from public.school_calendar cal
    where cal.calendar_date = p_start_date;

    if v_day_type in ('holiday', 'no_school') then
      return presisi7_private.response(
        false,
        'VALIDATION_ERROR',
        'Tanggal yang dipilih bukan hari belajar.',
        '{}'::jsonb,
        v_correlation_id
      );
    end if;

    select e.class_id into v_class_id
    from presisi7_private.resolve_effective_enrollment(p_student_id, p_start_date) e;

    if v_class_id is null then
      return presisi7_private.response(
        false,
        'VALIDATION_ERROR',
        'Siswa belum memiliki kelas pada tanggal tersebut.',
        '{}'::jsonb,
        v_correlation_id
      );
    end if;

    v_schedule := presisi7_private.resolve_schedule(v_class_id, p_start_date);

    if v_schedule.id is null then
      return presisi7_private.response(
        false,
        'VALIDATION_ERROR',
        'Jadwal kelas belum diatur pada tanggal tersebut. Hubungi TU/Admin.',
        '{}'::jsonb,
        v_correlation_id
      );
    end if;

    if v_day_part = 'late_arrival' then
      if v_partial_at <= v_schedule.check_in_end or v_partial_at > v_schedule.check_out_start then
        return presisi7_private.response(
          false,
          'VALIDATION_ERROR',
          'Jam datang harus setelah jam masuk berakhir ('
            || to_char(v_schedule.check_in_end, 'HH24:MI')
            || ') dan sebelum jam pulang dimulai ('
            || to_char(v_schedule.check_out_start, 'HH24:MI')
            || ').',
          '{}'::jsonb,
          v_correlation_id
        );
      end if;
    else
      if v_partial_at < v_schedule.check_in_start or v_partial_at >= v_schedule.check_out_end then
        return presisi7_private.response(
          false,
          'VALIDATION_ERROR',
          'Jam pulang harus di antara jam masuk ('
            || to_char(v_schedule.check_in_start, 'HH24:MI')
            || ') dan sebelum jam pulang berakhir ('
            || to_char(v_schedule.check_out_end, 'HH24:MI')
            || ').',
          '{}'::jsonb,
          v_correlation_id
        );
      end if;
    end if;
  end if;

  v_fingerprint := presisi7_private.fingerprint(
    array[
      'submit_attendance_request',
      p_student_id::text,
      v_request_type::text,
      p_start_date::text,
      p_end_date::text,
      trim(p_reason),
      p_attachment_path,
      v_day_part::text,
      coalesce(v_partial_at::text, '')
    ]
  );

  v_idem := presisi7_private.check_idempotent(p_idempotency_key, 'submit_attendance_request', v_fingerprint);
  if v_idem is not null then
    if v_idem->>'status' = 'conflict' then
      return presisi7_private.response(false, 'IDEMPOTENCY_CONFLICT', 'Idempotency key sudah dipakai untuk permintaan berbeda.', '{}'::jsonb, v_correlation_id);
    end if;
    if v_idem->'response' is null then
      return presisi7_private.response(false, 'CONFLICT', 'Permintaan dengan idempotency key ini masih diproses.', '{}'::jsonb, v_correlation_id);
    end if;
    v_response := v_idem->'response';
    return jsonb_set(v_response, '{data}',
      coalesce(v_response->'data', '{}'::jsonb) || jsonb_build_object('replayed', true), true);
  end if;

  if exists (
    select 1
    from public.attendance_requests r
    where r.student_id = p_student_id
      and r.status in ('pending','approved')
      and daterange(r.start_date, r.end_date, '[]')
          && daterange(p_start_date, p_end_date, '[]')
  ) then
    return presisi7_private.response(false, 'CONFLICT', 'Rentang tanggal bertumpang tindih dengan pengajuan lain.', '{}'::jsonb, v_correlation_id);
  end if;

  v_idem := presisi7_private.claim_idempotent(p_idempotency_key, 'submit_attendance_request', v_fingerprint);
  if v_idem->>'status' = 'conflict' then
    return presisi7_private.response(false, 'IDEMPOTENCY_CONFLICT', 'Idempotency key sudah dipakai untuk permintaan berbeda.', '{}'::jsonb, v_correlation_id);
  end if;
  if v_idem->>'status' = 'replay' then
    if v_idem->'response' is null then
      return presisi7_private.response(false, 'CONFLICT', 'Permintaan dengan idempotency key ini masih diproses.', '{}'::jsonb, v_correlation_id);
    end if;
    v_response := v_idem->'response';
    return jsonb_set(v_response, '{data}',
      coalesce(v_response->'data', '{}'::jsonb) || jsonb_build_object('replayed', true), true);
  end if;

  begin
    insert into public.attendance_requests (
      student_id,
      request_type,
      start_date,
      end_date,
      reason,
      attachment_path,
      status,
      submitted_by,
      day_part,
      partial_at
    )
    values (
      v_student.id,
      v_request_type,
      p_start_date,
      p_end_date,
      trim(p_reason),
      p_attachment_path,
      'pending',
      v_uid,
      v_day_part,
      v_partial_at
    )
    returning * into v_request;
  exception
    when exclusion_violation then
      delete from presisi7_private.idempotency_keys where key = p_idempotency_key;
      return presisi7_private.response(false, 'CONFLICT', 'Rentang tanggal bertumpang tindih dengan pengajuan lain.', '{}'::jsonb, v_correlation_id);
  end;

  perform presisi7_private.write_audit(
    v_uid,
    'attendance_request.submit',
    'attendance_requests',
    v_request.id,
    null,
    jsonb_build_object(
      'request_id', v_request.id,
      'student_id', v_request.student_id,
      'request_type', v_request.request_type,
      'day_part', v_request.day_part,
      'partial_at', v_request.partial_at,
      'start_date', v_request.start_date,
      'end_date', v_request.end_date,
      'status', v_request.status,
      'has_attachment', v_request.attachment_path is not null
    ),
    null,
    v_correlation_id
  );

  v_response := presisi7_private.response(
    true,
    'REQUEST_SUBMITTED',
    'Pengajuan berhasil dibuat dan menunggu review.',
    jsonb_build_object(
      'request_id', v_request.id,
      'student_id', v_request.student_id,
      'request_type', v_request.request_type,
      'day_part', v_request.day_part::text,
      'partial_at', to_char(v_request.partial_at, 'HH24:MI'),
      'start_date', v_request.start_date,
      'end_date', v_request.end_date,
      'status', v_request.status,
      'replayed', false
    ),
    v_correlation_id
  );

  perform presisi7_private.finish_idempotent(p_idempotency_key, v_response);

  return v_response;
end;
$$;

revoke all on function public.rpc_submit_attendance_request(uuid, text, date, date, text, text, uuid, text, time) from public, anon;
grant execute on function public.rpc_submit_attendance_request(uuid, text, date, date, text, text, uuid, text, time) to authenticated;

-- ---------------------------------------------------------------------------
-- Keputusan akhir TU/Admin.
-- Setengah hari tidak menimpa kehadiran hadir/terlambat. Alpa yang sudah
-- tercatat pada izin datang terlambat diubah menjadi izin agar tidak
-- terhitung alpa, dan scan berikutnya menaikkannya menjadi hadir.
-- ---------------------------------------------------------------------------
create or replace function public.rpc_review_attendance_request(
  p_request_id uuid,
  p_decision text,
  p_review_notes text default null,
  p_idempotency_key uuid default gen_random_uuid()
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, extensions
as $$
declare
  v_uid uuid := (select auth.uid());
  v_role public.app_role;
  v_correlation_id uuid := gen_random_uuid();
  v_now timestamptz := clock_timestamp();
  v_decision public.request_status;
  v_request public.attendance_requests%rowtype;
  v_enrollment record;
  v_schedule public.schedules%rowtype;
  v_request_local date;
  v_request_time time;
  v_existing public.attendance%rowtype;
  v_attendance public.attendance%rowtype;
  v_day_type public.calendar_day_type;
  v_date date;
  v_applied jsonb := '[]'::jsonb;
  v_skipped jsonb := '[]'::jsonb;
  v_pending jsonb := '[]'::jsonb;
  v_new_status public.attendance_status;
  v_fingerprint text;
  v_idem jsonb;
  v_response jsonb;
begin
  if v_uid is null then
    return presisi7_private.response(false, 'UNAUTHENTICATED', 'Sesi tidak valid.', '{}'::jsonb, v_correlation_id);
  end if;

  v_role := public.get_my_role();
  if v_role is null or v_role not in ('admin', 'petugas_tu', 'wali_kelas') then
    return presisi7_private.response(false, 'FORBIDDEN', 'Anda tidak berwenang mereview pengajuan.', '{}'::jsonb, v_correlation_id);
  end if;

  if p_decision is null or p_decision not in ('approved','rejected') then
    return presisi7_private.response(false, 'VALIDATION_ERROR', 'Keputusan review tidak valid.', '{}'::jsonb, v_correlation_id);
  end if;
  v_decision := p_decision::public.request_status;

  if v_role = 'wali_kelas' and v_decision <> 'rejected' then
    return presisi7_private.response(false, 'FORBIDDEN', 'Wali kelas hanya dapat menolak atau memverifikasi pengajuan.', '{}'::jsonb, v_correlation_id);
  end if;

  if p_review_notes is not null and char_length(trim(p_review_notes)) < 5 and trim(p_review_notes) <> '' then
    return presisi7_private.response(false, 'VALIDATION_ERROR', 'Catatan review minimal 5 karakter atau kosong.', '{}'::jsonb, v_correlation_id);
  end if;

  v_fingerprint := presisi7_private.fingerprint(
    array[
      'review_attendance_request',
      p_request_id::text,
      v_decision::text,
      trim(coalesce(p_review_notes, ''))
    ]
  );

  v_idem := presisi7_private.check_idempotent(p_idempotency_key, 'review_attendance_request', v_fingerprint);
  if v_idem is not null then
    if v_idem->>'status' = 'conflict' then
      return presisi7_private.response(false, 'IDEMPOTENCY_CONFLICT', 'Idempotency key sudah dipakai untuk permintaan berbeda.', '{}'::jsonb, v_correlation_id);
    end if;
    if v_idem->'response' is null then
      return presisi7_private.response(false, 'CONFLICT', 'Permintaan dengan idempotency key ini masih diproses.', '{}'::jsonb, v_correlation_id);
    end if;
    v_response := v_idem->'response';
    return jsonb_set(v_response, '{data}',
      coalesce(v_response->'data', '{}'::jsonb) || jsonb_build_object('replayed', true), true);
  end if;

  select r.* into v_request
  from public.attendance_requests r
  where r.id = p_request_id
  for update;

  if not found then
    return presisi7_private.response(false, 'NOT_FOUND', 'Pengajuan tidak ditemukan.', '{}'::jsonb, v_correlation_id);
  end if;

  if v_request.status <> 'pending' then
    return presisi7_private.response(false, 'CONFLICT', 'Pengajuan sudah direview.', '{}'::jsonb, v_correlation_id);
  end if;

  if v_role = 'wali_kelas' and not public.is_homeroom_student(v_request.student_id) then
    return presisi7_private.response(false, 'FORBIDDEN', 'Siswa bukan anggota kelas binaan Anda.', '{}'::jsonb, v_correlation_id);
  end if;

  if v_decision = 'approved' and v_request.verified_at is null then
    return presisi7_private.response(
      false,
      'NOT_VERIFIED',
      'Pengajuan belum diverifikasi wali kelas. Verifikasi terlebih dahulu sebelum disetujui.',
      '{}'::jsonb,
      v_correlation_id
    );
  end if;

  v_idem := presisi7_private.claim_idempotent(p_idempotency_key, 'review_attendance_request', v_fingerprint);
  if v_idem->>'status' = 'conflict' then
    return presisi7_private.response(false, 'IDEMPOTENCY_CONFLICT', 'Idempotency key sudah dipakai untuk permintaan berbeda.', '{}'::jsonb, v_correlation_id);
  end if;
  if v_idem->>'status' = 'replay' then
    if v_idem->'response' is null then
      return presisi7_private.response(false, 'CONFLICT', 'Permintaan dengan idempotency key ini masih diproses.', '{}'::jsonb, v_correlation_id);
    end if;
    v_response := v_idem->'response';
    return jsonb_set(v_response, '{data}',
      coalesce(v_response->'data', '{}'::jsonb) || jsonb_build_object('replayed', true), true);
  end if;

  if v_decision = 'approved' and v_request.day_part = 'full_day' then
    v_new_status := case
      when v_request.request_type = 'izin' then 'izin'::public.attendance_status
      else 'sakit'::public.attendance_status
    end;

    v_request_local := (v_request.created_at at time zone 'Asia/Jakarta')::date;
    v_request_time := (v_request.created_at at time zone 'Asia/Jakarta')::time;

    for v_date in
      select generate_series(v_request.start_date, v_request.end_date, interval '1 day')::date
    loop
      select cal.day_type into v_day_type
      from public.school_calendar cal
      where cal.calendar_date = v_date;

      if v_day_type in ('holiday', 'no_school') then
        v_skipped := v_skipped || jsonb_build_array(
          jsonb_build_object('date', v_date, 'reason', 'Hari libur')
        );
        continue;
      end if;

      select e.class_id, e.academic_year_id
        into v_enrollment
      from presisi7_private.resolve_effective_enrollment(v_request.student_id, v_date) e;

      if not found then
        v_skipped := v_skipped || jsonb_build_array(
          jsonb_build_object('date', v_date, 'reason', 'Tidak ada enrollment efektif')
        );
        continue;
      end if;

      v_schedule := presisi7_private.resolve_schedule(v_enrollment.class_id, v_date);

      perform pg_catalog.pg_advisory_xact_lock(
        pg_catalog.hashtextextended(v_request.student_id::text || ':' || v_date::text, 0)
      );

      select a.* into v_existing
      from public.attendance a
      where a.student_id = v_request.student_id
        and a.attendance_date = v_date;

      if v_existing.id is not null and v_existing.status in ('hadir','terlambat','bolos','izin','sakit') then
        if v_existing.status in ('hadir','terlambat')
           and v_schedule.id is not null
           and v_request_local = v_date
           and v_request_time >= v_schedule.check_in_start
           and v_request_time <= v_schedule.check_out_end then
          null;
        else
          v_skipped := v_skipped || jsonb_build_array(
            jsonb_build_object(
              'date', v_date,
              'reason',
              case
                when v_existing.status in ('hadir','terlambat') then 'Kehadiran sudah tercatat dan pengajuan dibuat di luar jam sekolah'
                when v_existing.status = 'bolos' then 'Kehadiran sudah tercatat'
                else 'Sudah ada izin/sakit lain'
              end
            )
          );
          continue;
        end if;
      end if;

      if v_existing.id is null then
        insert into public.attendance (
          student_id,
          class_id,
          academic_year_id,
          attendance_date,
          status,
          attendance_request_id
        )
        values (
          v_request.student_id,
          v_enrollment.class_id,
          v_enrollment.academic_year_id,
          v_date,
          v_new_status,
          v_request.id
        )
        returning * into v_attendance;
      else
        update public.attendance
        set status = v_new_status,
            check_in_at = null,
            check_out_at = null,
            attendance_request_id = v_request.id
        where id = v_existing.id
        returning * into v_attendance;
      end if;

      insert into public.attendance_events (
        attendance_id,
        student_id,
        event_type,
        source,
        actor_id,
        idempotency_key,
        correlation_id,
        metadata
      )
      values (
        v_attendance.id,
        v_request.student_id,
        'request_approved',
        'request',
        v_uid,
        gen_random_uuid(),
        v_correlation_id,
        jsonb_build_object(
          'request_id', v_request.id,
          'request_type', v_request.request_type,
          'attendance_date', v_date,
          'replaced_status', v_existing.status
        )
      );

      v_applied := v_applied || jsonb_build_array(v_date);
    end loop;
  elsif v_decision = 'approved' then
    v_date := v_request.start_date;

    select cal.day_type into v_day_type
    from public.school_calendar cal
    where cal.calendar_date = v_date;

    if v_day_type in ('holiday', 'no_school') then
      v_skipped := v_skipped || jsonb_build_array(
        jsonb_build_object('date', v_date, 'reason', 'Hari libur')
      );
    else
      select e.class_id, e.academic_year_id
        into v_enrollment
      from presisi7_private.resolve_effective_enrollment(v_request.student_id, v_date) e;

      if not found then
        v_skipped := v_skipped || jsonb_build_array(
          jsonb_build_object('date', v_date, 'reason', 'Tidak ada enrollment efektif')
        );
      else
        perform pg_catalog.pg_advisory_xact_lock(
          pg_catalog.hashtextextended(v_request.student_id::text || ':' || v_date::text, 0)
        );

        select a.* into v_existing
        from public.attendance a
        where a.student_id = v_request.student_id
          and a.attendance_date = v_date;

        if v_request.day_part = 'late_arrival' then
          if v_existing.id is not null and v_existing.status = 'alpa' then
            update public.attendance
            set status = 'izin',
                attendance_request_id = v_request.id,
                notes = concat_ws(
                  '; ',
                  nullif(v_existing.notes, ''),
                  'Izin datang terlambat sampai pukul ' || to_char(v_request.partial_at, 'HH24:MI')
                )
            where id = v_existing.id
            returning * into v_attendance;

            insert into public.attendance_events (
              attendance_id,
              student_id,
              event_type,
              source,
              actor_id,
              idempotency_key,
              correlation_id,
              metadata
            )
            values (
              v_attendance.id,
              v_request.student_id,
              'request_approved',
              'request',
              v_uid,
              gen_random_uuid(),
              v_correlation_id,
              jsonb_build_object(
                'request_id', v_request.id,
                'request_type', v_request.request_type,
                'attendance_date', v_date,
                'day_part', v_request.day_part,
                'partial_at', v_request.partial_at,
                'replaced_status', v_existing.status
              )
            );

            v_applied := v_applied || jsonb_build_array(v_date);
          else
            v_pending := v_pending || jsonb_build_array(
              jsonb_build_object('date', v_date, 'reason', 'Menunggu scan masuk siswa')
            );
          end if;
        elsif v_existing.id is not null and v_existing.status in ('hadir', 'terlambat') then
          update public.attendance
          set notes = concat_ws(
                '; ',
                nullif(v_existing.notes, ''),
                'Izin pulang lebih awal mulai pukul ' || to_char(v_request.partial_at, 'HH24:MI')
              )
          where id = v_existing.id
          returning * into v_attendance;

          insert into public.attendance_events (
            attendance_id,
            student_id,
            event_type,
            source,
            actor_id,
            idempotency_key,
            correlation_id,
            metadata
          )
          values (
            v_attendance.id,
            v_request.student_id,
            'request_approved',
            'request',
            v_uid,
            gen_random_uuid(),
            v_correlation_id,
            jsonb_build_object(
              'request_id', v_request.id,
              'request_type', v_request.request_type,
              'attendance_date', v_date,
              'day_part', v_request.day_part,
              'partial_at', v_request.partial_at,
              'replaced_status', v_existing.status
            )
          );

          v_applied := v_applied || jsonb_build_array(v_date);
        else
          v_pending := v_pending || jsonb_build_array(
            jsonb_build_object('date', v_date, 'reason', 'Keterangan ditambahkan saat siswa scan')
          );
        end if;
      end if;
    end if;
  end if;

  update public.attendance_requests
  set status = v_decision,
      reviewed_by = v_uid,
      reviewed_at = v_now,
      review_notes = nullif(trim(coalesce(p_review_notes, '')), '')
  where id = v_request.id
  returning * into v_request;

  perform presisi7_private.write_audit(
    v_uid,
    'attendance_request.review',
    'attendance_requests',
    v_request.id,
    null,
    jsonb_build_object(
      'request_id', v_request.id,
      'student_id', v_request.student_id,
      'request_type', v_request.request_type,
      'day_part', v_request.day_part,
      'partial_at', v_request.partial_at,
      'start_date', v_request.start_date,
      'end_date', v_request.end_date,
      'status', v_request.status,
      'verified_by', v_request.verified_by,
      'verified_at', v_request.verified_at,
      'applied_dates', v_applied,
      'skipped_dates', v_skipped,
      'pending_dates', v_pending
    ),
    null,
    v_correlation_id
  );

  v_response := presisi7_private.response(
    true,
    case when v_decision = 'approved' then 'REQUEST_APPROVED' else 'REQUEST_REJECTED' end,
    case when v_decision = 'approved' then 'Pengajuan disetujui.' else 'Pengajuan ditolak.' end,
    jsonb_build_object(
      'request_id', v_request.id,
      'status', v_request.status,
      'day_part', v_request.day_part::text,
      'partial_at', to_char(v_request.partial_at, 'HH24:MI'),
      'applied_dates', v_applied,
      'skipped_dates', v_skipped,
      'pending_dates', v_pending,
      'applied_count', jsonb_array_length(v_applied),
      'skipped_count', jsonb_array_length(v_skipped),
      'pending_count', jsonb_array_length(v_pending),
      'replayed', false
    ),
    v_correlation_id
  );

  perform presisi7_private.finish_idempotent(p_idempotency_key, v_response);

  return v_response;
end;
$$;

revoke all on function public.rpc_review_attendance_request(uuid, text, text, uuid) from public, anon;
grant execute on function public.rpc_review_attendance_request(uuid, text, text, uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- Daftar pengajuan: sertakan lingkup waktu.
-- ---------------------------------------------------------------------------
create or replace function public.rpc_list_attendance_requests(
  p_status text default 'all',
  p_request_type text default 'all',
  p_search text default null,
  p_limit integer default 50,
  p_offset integer default 0,
  p_class_id uuid default null,
  p_start_date date default null,
  p_end_date date default null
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
  v_status text := lower(coalesce(nullif(trim(p_status), ''), 'all'));
  v_type text := lower(coalesce(nullif(trim(p_request_type), ''), 'all'));
  v_search text := nullif(trim(coalesce(p_search, '')), '');
  v_limit integer := coalesce(p_limit, 50);
  v_offset integer := coalesce(p_offset, 0);
  v_rows jsonb := '[]'::jsonb;
  v_total bigint := 0;
begin
  if v_uid is null then
    return presisi7_private.response(false, 'UNAUTHENTICATED', 'Sesi tidak valid.', '{}'::jsonb, v_correlation_id);
  end if;

  v_role := public.get_my_role();
  if v_role is null or v_role not in ('admin', 'petugas_tu', 'wali_kelas', 'siswa') then
    return presisi7_private.response(false, 'FORBIDDEN', 'Anda tidak berwenang melihat pengajuan izin/sakit.', '{}'::jsonb, v_correlation_id);
  end if;

  if v_status not in ('all', 'pending', 'approved', 'rejected') then
    return presisi7_private.response(false, 'VALIDATION_ERROR', 'Status pengajuan tidak valid.', '{}'::jsonb, v_correlation_id);
  end if;

  if v_type not in ('all', 'izin', 'sakit') then
    return presisi7_private.response(false, 'VALIDATION_ERROR', 'Jenis pengajuan tidak valid.', '{}'::jsonb, v_correlation_id);
  end if;

  if v_limit < 1 or v_limit > 200 or v_offset < 0 then
    return presisi7_private.response(false, 'VALIDATION_ERROR', 'Limit 1-200 dan offset tidak boleh negatif.', '{}'::jsonb, v_correlation_id);
  end if;

  if (p_start_date is null) <> (p_end_date is null) then
    return presisi7_private.response(false, 'VALIDATION_ERROR', 'Rentang tanggal pengajuan harus diisi keduanya.', '{}'::jsonb, v_correlation_id);
  end if;

  if p_start_date is not null then
    if p_end_date < p_start_date then
      return presisi7_private.response(false, 'VALIDATION_ERROR', 'Rentang tanggal pengajuan tidak valid.', '{}'::jsonb, v_correlation_id);
    end if;
    if p_end_date - p_start_date > 366 then
      return presisi7_private.response(false, 'VALIDATION_ERROR', 'Rentang tanggal pengajuan maksimal 366 hari.', '{}'::jsonb, v_correlation_id);
    end if;
  end if;

  select count(*)
    into v_total
  from public.attendance_requests r
  join public.students s on s.id = r.student_id
  where (v_status = 'all' or r.status::text = v_status)
    and (v_type = 'all' or r.request_type::text = v_type)
    and (
      v_search is null
      or s.full_name ilike '%' || v_search || '%'
      or s.nis ilike '%' || v_search || '%'
    )
    and (p_start_date is null or r.end_date >= p_start_date)
    and (p_end_date is null or r.start_date <= p_end_date)
    and (
      p_class_id is null
      or exists (
        select 1
        from presisi7_private.resolve_effective_enrollment(r.student_id, r.start_date) en
        where en.class_id = p_class_id
      )
    )
    and (
      v_role in ('admin', 'petugas_tu')
      or (v_role = 'wali_kelas' and public.is_homeroom_student(r.student_id))
      or (v_role = 'siswa' and public.is_own_student(r.student_id))
    );

  select coalesce(jsonb_agg(to_jsonb(t) order by t.pending_rank desc, t.created_at desc), '[]'::jsonb)
    into v_rows
  from (
    select
      r.id as request_id,
      r.student_id,
      s.full_name as student_name,
      presisi7_private.mask_nis(s.nis, v_role) as nis,
      coalesce(c.name, '-') as class_name,
      r.request_type,
      r.day_part::text as day_part,
      to_char(r.partial_at, 'HH24:MI') as partial_at,
      r.start_date,
      r.end_date,
      r.reason,
      r.status,
      r.review_notes,
      r.verification_notes,
      to_char(r.created_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') as created_at,
      to_char(r.reviewed_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') as reviewed_at,
      to_char(r.verified_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') as verified_at,
      coalesce(submitter.full_name, '-') as submitted_by_name,
      coalesce(reviewer.full_name, '-') as reviewed_by_name,
      coalesce(verifier.full_name, '-') as verified_by_name,
      case
        when r.status = 'pending' and r.verified_at is null then 'awaiting_homeroom'
        when r.status = 'pending' then 'awaiting_final'
        else 'done'
      end as verification_stage,
      case when v_role in ('admin', 'petugas_tu', 'wali_kelas') then r.attachment_path else null end as attachment_path,
      (r.attachment_path is not null) as has_attachment,
      case when r.status = 'pending' then 1 else 0 end as pending_rank
    from public.attendance_requests r
    join public.students s on s.id = r.student_id
    left join lateral presisi7_private.resolve_effective_enrollment(r.student_id, r.start_date) en on true
    left join public.classes c on c.id = en.class_id
    left join public.profiles submitter on submitter.id = r.submitted_by
    left join public.profiles reviewer on reviewer.id = r.reviewed_by
    left join public.profiles verifier on verifier.id = r.verified_by
    where (v_status = 'all' or r.status::text = v_status)
      and (v_type = 'all' or r.request_type::text = v_type)
      and (
        v_search is null
        or s.full_name ilike '%' || v_search || '%'
        or s.nis ilike '%' || v_search || '%'
      )
      and (p_start_date is null or r.end_date >= p_start_date)
      and (p_end_date is null or r.start_date <= p_end_date)
      and (
        p_class_id is null
        or exists (
          select 1
          from presisi7_private.resolve_effective_enrollment(r.student_id, r.start_date) en2
          where en2.class_id = p_class_id
        )
      )
      and (
        v_role in ('admin', 'petugas_tu')
        or (v_role = 'wali_kelas' and public.is_homeroom_student(r.student_id))
        or (v_role = 'siswa' and public.is_own_student(r.student_id))
      )
    order by pending_rank desc, created_at desc
    limit v_limit
    offset v_offset
  ) t;

  return presisi7_private.response(
    true,
    'ATTENDANCE_REQUESTS_LISTED',
    'Daftar pengajuan izin/sakit berhasil diambil.',
    jsonb_build_object(
      'requests', v_rows,
      'total', v_total,
      'limit', v_limit,
      'offset', v_offset,
      'status', v_status,
      'request_type', v_type,
      'class_id', p_class_id,
      'start_date', p_start_date,
      'end_date', p_end_date
    ),
    v_correlation_id
  );
end;
$$;

revoke all on function public.rpc_list_attendance_requests(text, text, text, integer, integer, uuid, date, date) from public, anon;
grant execute on function public.rpc_list_attendance_requests(text, text, text, integer, integer, uuid, date, date) to authenticated;

-- ---------------------------------------------------------------------------
-- Scan QR: dukung izin setengah hari.
--   * late_arrival memperpanjang jendela scan masuk sampai jam yang disetujui
--     dan mencatat status hadir, bukan terlambat.
--   * early_leave memajukan awal jendela scan pulang.
--   * Baris izin hasil persetujuan datang terlambat dinaikkan menjadi hadir
--     saat siswa benar-benar scan.
-- ---------------------------------------------------------------------------
create or replace function public.rpc_scan_qr_attendance(
  p_raw_token text,
  p_device_id uuid,
  p_device_secret text,
  p_mode text default 'auto',
  p_idempotency_key uuid default gen_random_uuid()
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, extensions
as $$
declare
  v_uid uuid := (select auth.uid());
  v_role public.app_role;
  v_correlation_id uuid := gen_random_uuid();
  v_now timestamptz := clock_timestamp();
  v_local_date date := (clock_timestamp() at time zone 'Asia/Jakarta')::date;
  v_local_time time := (clock_timestamp() at time zone 'Asia/Jakarta')::time;
  v_mode text := lower(coalesce(nullif(trim(p_mode), ''), 'auto'));
  v_token_hash text;
  v_token public.qr_tokens%rowtype;
  v_student public.students%rowtype;
  v_device public.devices%rowtype;
  v_settings public.school_settings%rowtype;
  v_enrollment record;
  v_schedule public.schedules%rowtype;
  v_day_type public.calendar_day_type;
  v_attendance public.attendance%rowtype;
  v_partial_late public.attendance_requests%rowtype;
  v_partial_early public.attendance_requests%rowtype;
  v_checkin_end time;
  v_checkout_start time;
  v_status public.attendance_status;
  v_event public.attendance_event_type;
  v_is_checkout boolean := false;
  v_is_partial_checkin boolean := false;
  v_note text;
  v_class_name text;
  v_fingerprint text;
  v_idem jsonb;
  v_response jsonb;
  v_data jsonb;
  v_prev_data jsonb;
begin
  if v_uid is null then
    return presisi7_private.response(false, 'UNAUTHENTICATED', 'Sesi tidak valid.', '{}'::jsonb, v_correlation_id);
  end if;

  v_role := public.get_my_role();
  if v_role is null or v_role not in ('admin', 'petugas_tu', 'petugas_piket') then
    return presisi7_private.response(false, 'FORBIDDEN', 'Anda tidak berwenang melakukan scan.', '{}'::jsonb, v_correlation_id);
  end if;

  if v_mode not in ('auto', 'check_in', 'check_out') then
    return presisi7_private.response(false, 'VALIDATION_ERROR', 'Mode scan tidak valid.', '{}'::jsonb, v_correlation_id);
  end if;

  if p_device_id is null or coalesce(trim(p_device_secret), '') = '' then
    return presisi7_private.response(false, 'VALIDATION_ERROR', 'Perangkat tidak lengkap.', '{}'::jsonb, v_correlation_id);
  end if;

  if p_raw_token is null or p_raw_token !~* '^([a-f0-9]{64}|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$' then
    return presisi7_private.response(false, 'INVALID_QR_TOKEN', 'Token QR tidak valid.', '{}'::jsonb, v_correlation_id);
  end if;

  if not presisi7_private.consume_rate_limit(
    'scan:' || v_uid::text || ':' || p_device_id::text,
    60,
    60
  ) then
    return presisi7_private.response(false, 'RATE_LIMITED', 'Terlalu banyak percobaan scan. Coba lagi sebentar.', '{}'::jsonb, v_correlation_id);
  end if;

  select d.* into v_device
  from public.devices d
  where d.id = p_device_id
    and d.is_active = true
    and d.revoked_at is null
    and d.device_secret_hash = encode(extensions.digest(trim(p_device_secret), 'sha256'), 'hex');

  if not found then
    return presisi7_private.response(false, 'ERR_UNAUTHORIZED_DEVICE', 'Perangkat tidak dikenali atau sudah dicabut.', '{}'::jsonb, v_correlation_id);
  end if;

  update public.devices
  set last_seen_at = v_now
  where id = v_device.id;

  if lower(trim(p_raw_token)) ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    select t.token_hash into v_token_hash
    from public.qr_tokens t
    where t.id = lower(trim(p_raw_token))::uuid
      and t.revoked_at is null;
  else
    v_token_hash := encode(extensions.digest(lower(trim(p_raw_token)), 'sha256'), 'hex');
  end if;

  select t.* into v_token
  from public.qr_tokens t
  where t.token_hash = v_token_hash
    and t.revoked_at is null;

  if not found then
    return presisi7_private.response(false, 'INVALID_QR_TOKEN', 'Token QR tidak valid.', '{}'::jsonb, v_correlation_id);
  end if;

  select s.* into v_student
  from public.students s
  where s.id = v_token.student_id;

  if not found or v_student.is_active = false then
    return presisi7_private.response(false, 'STUDENT_INACTIVE', 'Siswa tidak aktif.', '{}'::jsonb, v_correlation_id);
  end if;

  v_fingerprint := presisi7_private.fingerprint(
    array['scan_qr_attendance', v_token_hash, p_device_id::text, v_mode]
  );

  v_idem := presisi7_private.check_idempotent(p_idempotency_key, 'scan_qr_attendance', v_fingerprint);

  if v_idem is not null then
    if v_idem->>'status' = 'conflict' then
      return presisi7_private.response(false, 'IDEMPOTENCY_CONFLICT', 'Idempotency key sudah dipakai untuk permintaan berbeda.', '{}'::jsonb, v_correlation_id);
    end if;

    if v_idem->'response' is null then
      return presisi7_private.response(false, 'CONFLICT', 'Permintaan dengan idempotency key ini masih diproses.', '{}'::jsonb, v_correlation_id);
    end if;

    v_response := v_idem->'response';
    v_prev_data := coalesce(v_response->'data', '{}'::jsonb) || jsonb_build_object('replayed', true);
    return jsonb_set(v_response, '{data}', v_prev_data, true);
  end if;

  -- Serialize all mutations for the same student and business date.
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(v_student.id::text || ':' || v_local_date::text, 0)
  );

  select e.class_id, e.academic_year_id
    into v_enrollment
  from presisi7_private.resolve_effective_enrollment(v_student.id, v_local_date) e;

  if not found then
    return presisi7_private.response(false, 'STUDENT_INACTIVE', 'Siswa tidak memiliki enrollment efektif hari ini.', '{}'::jsonb, v_correlation_id);
  end if;

  select cal.day_type into v_day_type
  from public.school_calendar cal
  where cal.calendar_date = v_local_date;

  if v_day_type in ('holiday', 'no_school') then
    return presisi7_private.response(false, 'ERR_HOLIDAY', 'Hari ini bukan hari belajar.', '{}'::jsonb, v_correlation_id);
  end if;

  v_schedule := presisi7_private.resolve_schedule(v_enrollment.class_id, v_local_date);
  if v_schedule.id is null then
    return presisi7_private.response(false, 'CONFIG_ERROR', 'Jadwal efektif belum dikonfigurasi untuk kelas ini.', '{}'::jsonb, v_correlation_id);
  end if;

  select ss.* into v_settings
  from public.school_settings ss
  where ss.id = 1;

  select a.* into v_attendance
  from public.attendance a
  where a.student_id = v_student.id
    and a.attendance_date = v_local_date;

  select r.* into v_partial_late
  from public.attendance_requests r
  where r.student_id = v_student.id
    and r.start_date = v_local_date
    and r.end_date = v_local_date
    and r.status = 'approved'
    and r.day_part = 'late_arrival';

  select r.* into v_partial_early
  from public.attendance_requests r
  where r.student_id = v_student.id
    and r.start_date = v_local_date
    and r.end_date = v_local_date
    and r.status = 'approved'
    and r.day_part = 'early_leave';

  v_checkin_end := case
    when v_partial_late.id is not null and v_partial_late.partial_at > v_schedule.check_in_end
      then v_partial_late.partial_at
    else v_schedule.check_in_end
  end;

  v_checkout_start := case
    when v_partial_early.id is not null and v_partial_early.partial_at < v_schedule.check_out_start
      then v_partial_early.partial_at
    else v_schedule.check_out_start
  end;

  if v_attendance.id is null then
    if v_mode = 'check_out' then
      return presisi7_private.response(false, 'CHECKIN_REQUIRED', 'Belum ada check-in untuk hari ini.', '{}'::jsonb, v_correlation_id);
    end if;

    if v_local_time < v_schedule.check_in_start or v_local_time > v_checkin_end then
      return presisi7_private.response(false, 'OUTSIDE_CHECKIN_WINDOW', 'Waktu scan masuk sudah di luar jadwal.', '{}'::jsonb, v_correlation_id);
    end if;

    if v_partial_late.id is not null and v_local_time <= v_partial_late.partial_at then
      v_status := 'hadir';
      v_note := 'Datang terlambat dengan izin sampai pukul ' || to_char(v_partial_late.partial_at, 'HH24:MI');
    else
      v_status := presisi7_private.checkin_status(
        v_local_time,
        v_schedule.on_time_until,
        v_schedule.late_grace_minutes
      );
    end if;

    if v_partial_early.id is not null then
      v_note := concat_ws(
        '; ',
        v_note,
        'Izin pulang lebih awal mulai pukul ' || to_char(v_partial_early.partial_at, 'HH24:MI')
      );
    end if;

    v_event := 'check_in';
    v_is_checkout := false;
  elsif v_mode <> 'check_out'
        and v_attendance.check_in_at is null
        and v_attendance.status = 'izin'
        and exists (
          select 1
          from public.attendance_requests r
          where r.id = v_attendance.attendance_request_id
            and r.status = 'approved'
            and r.day_part = 'late_arrival'
            and r.start_date = v_local_date
        ) then
    if v_local_time > v_checkin_end then
      return presisi7_private.response(false, 'OUTSIDE_CHECKIN_WINDOW', 'Waktu scan masuk sudah di luar jadwal yang disetujui.', '{}'::jsonb, v_correlation_id);
    end if;

    v_status := 'hadir';
    v_event := 'check_in';
    v_is_checkout := false;
    v_is_partial_checkin := true;
    v_note := 'Hadir setelah izin datang terlambat';
  else
    if v_mode = 'check_in' then
      return presisi7_private.response(false, 'ALREADY_RECORDED', 'Kehadiran hari ini sudah tercatat.', '{}'::jsonb, v_correlation_id);
    end if;

    if v_settings.require_checkout_scan = false then
      return presisi7_private.response(false, 'ALREADY_RECORDED', 'Check-out tidak diwajibkan dan kehadiran sudah tercatat.', '{}'::jsonb, v_correlation_id);
    end if;

    if v_attendance.status not in ('hadir', 'terlambat') then
      return presisi7_private.response(false, 'ALREADY_RECORDED', 'Kehadiran hari ini sudah tercatat dengan status ' || v_attendance.status::text || '.', '{}'::jsonb, v_correlation_id);
    end if;

    if v_attendance.check_out_at is not null then
      return presisi7_private.response(false, 'ALREADY_RECORDED', 'Check-out hari ini sudah tercatat.', '{}'::jsonb, v_correlation_id);
    end if;

    if v_local_time < v_checkout_start or v_local_time > v_schedule.check_out_end then
      return presisi7_private.response(false, 'OUTSIDE_CHECKOUT_WINDOW', 'Waktu scan pulang belum atau sudah di luar jadwal.', '{}'::jsonb, v_correlation_id);
    end if;

    v_status := v_attendance.status;
    v_event := 'check_out';
    v_is_checkout := true;
  end if;

  -- Claim the key only after every validation passed. Any unexpected write
  -- error rolls the key back together with the attendance mutation.
  v_idem := presisi7_private.claim_idempotent(p_idempotency_key, 'scan_qr_attendance', v_fingerprint);

  if v_idem->>'status' = 'conflict' then
    return presisi7_private.response(false, 'IDEMPOTENCY_CONFLICT', 'Idempotency key sudah dipakai untuk permintaan berbeda.', '{}'::jsonb, v_correlation_id);
  end if;

  if v_idem->>'status' = 'replay' then
    if v_idem->'response' is null then
      return presisi7_private.response(false, 'CONFLICT', 'Permintaan dengan idempotency key ini masih diproses.', '{}'::jsonb, v_correlation_id);
    end if;
    v_response := v_idem->'response';
    v_prev_data := coalesce(v_response->'data', '{}'::jsonb) || jsonb_build_object('replayed', true);
    return jsonb_set(v_response, '{data}', v_prev_data, true);
  end if;

  if v_is_checkout then
    update public.attendance
    set check_out_at = v_now
    where id = v_attendance.id
    returning * into v_attendance;
  elsif v_is_partial_checkin then
    update public.attendance
    set status = v_status,
        check_in_at = v_now,
        notes = concat_ws('; ', nullif(v_attendance.notes, ''), v_note)
    where id = v_attendance.id
    returning * into v_attendance;
  else
    insert into public.attendance (
      student_id,
      class_id,
      academic_year_id,
      attendance_date,
      status,
      check_in_at,
      notes
    )
    values (
      v_student.id,
      v_enrollment.class_id,
      v_enrollment.academic_year_id,
      v_local_date,
      v_status,
      v_now,
      v_note
    )
    returning * into v_attendance;
  end if;

  insert into public.attendance_events (
    attendance_id,
    student_id,
    event_type,
    source,
    device_id,
    actor_id,
    idempotency_key,
    correlation_id,
    metadata
  )
  values (
    v_attendance.id,
    v_student.id,
    v_event,
    'qr_scan',
    v_device.id,
    v_uid,
    p_idempotency_key,
    v_correlation_id,
    jsonb_build_object(
      'mode', v_mode,
      'local_date', v_local_date,
      'local_time', v_local_time,
      'schedule_id', v_schedule.id,
      'day_part', case
        when v_partial_late.id is not null then 'late_arrival'
        when v_partial_early.id is not null then 'early_leave'
        else 'full_day'
      end,
      'partial_at', coalesce(v_partial_late.partial_at, v_partial_early.partial_at)
    )
  );

  perform presisi7_private.write_audit(
    v_uid,
    'attendance.' || v_event::text,
    'attendance',
    v_attendance.id,
    null,
    jsonb_build_object(
      'student_id', v_student.id,
      'class_id', v_attendance.class_id,
      'attendance_date', v_attendance.attendance_date,
      'status', v_attendance.status,
      'check_in_at', v_attendance.check_in_at,
      'check_out_at', v_attendance.check_out_at,
      'notes', v_attendance.notes
    ),
    null,
    v_correlation_id
  );

  select c.name into v_class_name
  from public.classes c
  where c.id = v_attendance.class_id;

  v_data := jsonb_build_object(
    'attendance_id', v_attendance.id,
    'student_name', v_student.full_name,
    'nis', presisi7_private.mask_nis(v_student.nis, v_role),
    'class_name', v_class_name,
    'status', v_attendance.status,
    'event_type', v_event,
    'attendance_date', v_attendance.attendance_date,
    'notes', v_attendance.notes,
    'recorded_at', to_char(v_now at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
    'check_in_at', case when v_attendance.check_in_at is null then null
      else to_char(v_attendance.check_in_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') end,
    'check_out_at', case when v_attendance.check_out_at is null then null
      else to_char(v_attendance.check_out_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') end,
    'replayed', false
  );

  v_response := presisi7_private.response(
    true,
    'ATTENDANCE_RECORDED',
    case when v_is_checkout then 'Kehadiran pulang berhasil dicatat.' else 'Kehadiran masuk berhasil dicatat.' end,
    v_data,
    v_correlation_id
  );

  perform presisi7_private.finish_idempotent(p_idempotency_key, v_response);

  return v_response;
end;
$$;

revoke all on function public.rpc_scan_qr_attendance(text, uuid, text, text, uuid) from public, anon;
grant execute on function public.rpc_scan_qr_attendance(text, uuid, text, text, uuid) to authenticated;
