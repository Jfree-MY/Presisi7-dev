-- Presisi7 | Migration 0039
-- In-app notifications for every role. Notifications are written by trusted
-- triggers only; clients can read their own rows and mark them as read via RPC.

create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  recipient_id uuid not null references public.profiles(id) on delete cascade,
  type text not null check (char_length(type) between 3 and 80),
  title text not null check (char_length(trim(title)) between 3 and 160),
  body text,
  link text,
  metadata jsonb not null default '{}'::jsonb,
  is_read boolean not null default false,
  created_at timestamptz not null default now(),
  read_at timestamptz,
  check (is_read or read_at is null),
  check (not is_read or read_at is not null)
);

create index notifications_recipient_created_idx
  on public.notifications (recipient_id, created_at desc);
create index notifications_recipient_unread_idx
  on public.notifications (recipient_id)
  where is_read = false;

alter table public.notifications enable row level security;

create policy notifications_select_own
  on public.notifications
  for select
  to authenticated
  using (recipient_id = (select auth.uid()));

revoke all on public.notifications from public, anon, authenticated;
grant select on public.notifications to authenticated;

-- ---------------------------------------------------------------------------
-- Internal writer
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
language sql
security definer
set search_path = pg_catalog, public
as $$
  insert into public.notifications (recipient_id, type, title, body, link, metadata)
  values (
    p_recipient_id,
    p_type,
    p_title,
    p_body,
    p_link,
    coalesce(p_metadata, '{}'::jsonb)
  )
  returning id;
$$;

revoke all on function presisi7_private.notify_user(uuid, text, text, text, text, jsonb)
  from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- New request: notify reviewers and the homeroom teacher.
-- ---------------------------------------------------------------------------

create or replace function presisi7_private.notify_request_created()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public, presisi7_private
as $$
declare
  v_student_name text;
  v_class_name text;
  v_homeroom uuid;
  v_type_label text;
  v_range text;
  v_recipient uuid;
begin
  select s.full_name into v_student_name
  from public.students s
  where s.id = new.student_id;

  select c.name, c.homeroom_teacher_id
    into v_class_name, v_homeroom
  from presisi7_private.resolve_effective_enrollment(new.student_id, new.start_date) e
  join public.classes c on c.id = e.class_id
  limit 1;

  v_type_label := case when new.request_type = 'izin' then 'izin' else 'sakit' end;
  v_range := to_char(new.start_date, 'DD-MM-YYYY')
    || case
         when new.end_date <> new.start_date
           then ' sampai ' || to_char(new.end_date, 'DD-MM-YYYY')
         else ''
       end;

  for v_recipient in
    select p.id
    from public.profiles p
    where p.is_active = true
      and p.role in ('admin', 'petugas_tu')
      and p.id <> new.submitted_by
    union
    select v_homeroom
    where v_homeroom is not null
      and v_homeroom <> new.submitted_by
  loop
    perform presisi7_private.notify_user(
      v_recipient,
      'request.new',
      'Pengajuan ' || v_type_label || ' baru',
      coalesce(v_student_name, 'Siswa')
        || case when v_class_name is null then '' else ' (' || v_class_name || ')' end
        || ' mengajukan ' || v_type_label || ' untuk ' || v_range || '.',
      '/pengajuan',
      jsonb_build_object(
        'request_id', new.id,
        'student_id', new.student_id,
        'request_type', new.request_type,
        'status', new.status
      )
    );
  end loop;

  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- Reviewed request: notify the submitter, the student account, and homeroom.
-- ---------------------------------------------------------------------------

create or replace function presisi7_private.notify_request_reviewed()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public, presisi7_private
as $$
declare
  v_student_name text;
  v_homeroom uuid;
  v_type_label text;
  v_range text;
  v_recipient uuid;
  v_decision text;
  v_notes text;
begin
  if old.status <> 'pending' or new.status not in ('approved', 'rejected') then
    return new;
  end if;

  select s.full_name, c.homeroom_teacher_id
    into v_student_name, v_homeroom
  from public.students s
  left join presisi7_private.resolve_effective_enrollment(new.student_id, new.start_date) e
    on true
  left join public.classes c on c.id = e.class_id
  where s.id = new.student_id
  limit 1;

  v_type_label := case when new.request_type = 'izin' then 'izin' else 'sakit' end;
  v_decision := case when new.status = 'approved' then 'disetujui' else 'ditolak' end;
  v_range := to_char(new.start_date, 'DD-MM-YYYY')
    || case
         when new.end_date <> new.start_date
           then ' sampai ' || to_char(new.end_date, 'DD-MM-YYYY')
         else ''
       end;
  v_notes := nullif(trim(coalesce(new.review_notes, '')), '');

  for v_recipient in
    select new.submitted_by
    union
    select s.user_id
    from public.students s
    where s.id = new.student_id
      and s.user_id is not null
    union
    select v_homeroom
    where v_homeroom is not null
  loop
    if v_recipient is not null and v_recipient is distinct from new.reviewed_by then
      perform presisi7_private.notify_user(
        v_recipient,
        case when new.status = 'approved' then 'request.approved' else 'request.rejected' end,
        'Pengajuan ' || v_type_label || ' ' || v_decision,
        'Pengajuan ' || v_type_label || ' ' || coalesce(v_student_name, 'siswa')
          || ' untuk ' || v_range || ' ' || v_decision || '.'
          || case when v_notes is null then '' else ' Catatan: ' || v_notes end,
        '/pengajuan',
        jsonb_build_object(
          'request_id', new.id,
          'student_id', new.student_id,
          'request_type', new.request_type,
          'status', new.status
        )
      );
    end if;
  end loop;

  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- Welcome notification for every new account.
-- ---------------------------------------------------------------------------

create or replace function presisi7_private.notify_profile_created()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public, presisi7_private
as $$
begin
  perform presisi7_private.notify_user(
    new.id,
    'account.welcome',
    'Selamat datang di Presisi7',
    'Akun ' || new.full_name || ' sudah aktif. Ganti kata sandi awal dari menu '
      || case when new.role = 'siswa' then 'Keamanan akun di portal.' else 'Akun saya.' end,
    case when new.role = 'siswa' then '/portal' else '/akun-saya' end,
    jsonb_build_object('role', new.role)
  );
  return new;
end;
$$;

drop trigger if exists attendance_requests_notify_created on public.attendance_requests;
create trigger attendance_requests_notify_created
  after insert on public.attendance_requests
  for each row execute function presisi7_private.notify_request_created();

drop trigger if exists attendance_requests_notify_reviewed on public.attendance_requests;
create trigger attendance_requests_notify_reviewed
  after update of status on public.attendance_requests
  for each row execute function presisi7_private.notify_request_reviewed();

drop trigger if exists profiles_notify_created on public.profiles;
create trigger profiles_notify_created
  after insert on public.profiles
  for each row execute function presisi7_private.notify_profile_created();

-- ---------------------------------------------------------------------------
-- Client RPCs
-- ---------------------------------------------------------------------------

create or replace function public.rpc_mark_notification_read(p_notification_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_uid uuid := (select auth.uid());
  v_correlation_id uuid := gen_random_uuid();
  v_updated integer;
begin
  if v_uid is null then
    return presisi7_private.response(false, 'UNAUTHENTICATED', 'Sesi tidak valid.', '{}'::jsonb, v_correlation_id);
  end if;

  if p_notification_id is null then
    return presisi7_private.response(false, 'VALIDATION_ERROR', 'Notifikasi wajib dipilih.', '{}'::jsonb, v_correlation_id);
  end if;

  update public.notifications
  set is_read = true,
      read_at = coalesce(read_at, now())
  where id = p_notification_id
    and recipient_id = v_uid
    and is_read = false;

  get diagnostics v_updated = row_count;

  if v_updated = 0 then
    if exists (
      select 1 from public.notifications
      where id = p_notification_id and recipient_id = v_uid
    ) then
      return presisi7_private.response(
        true,
        'NOTIFICATION_ALREADY_READ',
        'Notifikasi sudah dibaca.',
        jsonb_build_object('id', p_notification_id, 'is_read', true),
        v_correlation_id
      );
    end if;

    return presisi7_private.response(false, 'NOT_FOUND', 'Notifikasi tidak ditemukan.', '{}'::jsonb, v_correlation_id);
  end if;

  return presisi7_private.response(
    true,
    'NOTIFICATION_READ',
    'Notifikasi ditandai sudah dibaca.',
    jsonb_build_object('id', p_notification_id, 'is_read', true),
    v_correlation_id
  );
end;
$$;

create or replace function public.rpc_mark_all_notifications_read()
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_uid uuid := (select auth.uid());
  v_correlation_id uuid := gen_random_uuid();
  v_updated integer;
begin
  if v_uid is null then
    return presisi7_private.response(false, 'UNAUTHENTICATED', 'Sesi tidak valid.', '{}'::jsonb, v_correlation_id);
  end if;

  update public.notifications
  set is_read = true,
      read_at = now()
  where recipient_id = v_uid
    and is_read = false;

  get diagnostics v_updated = row_count;

  return presisi7_private.response(
    true,
    'NOTIFICATIONS_READ',
    'Semua notifikasi ditandai sudah dibaca.',
    jsonb_build_object('updated_count', v_updated),
    v_correlation_id
  );
end;
$$;

revoke all on function public.rpc_mark_notification_read(uuid) from public, anon;
grant execute on function public.rpc_mark_notification_read(uuid) to authenticated;

revoke all on function public.rpc_mark_all_notifications_read() from public, anon;
grant execute on function public.rpc_mark_all_notifications_read() to authenticated;

-- ---------------------------------------------------------------------------
-- Realtime
-- ---------------------------------------------------------------------------

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (
       select 1
       from pg_publication_tables
       where pubname = 'supabase_realtime'
         and schemaname = 'public'
         and tablename = 'notifications'
     ) then
    alter publication supabase_realtime add table public.notifications;
  end if;
end;
$$;
