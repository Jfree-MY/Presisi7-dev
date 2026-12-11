-- Presisi7 | Migration 0040
-- Kepala sekolah is an alias of admin in the UI and must also receive new
-- request notifications. This replaces the function from 0039 without
-- changing its contract.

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
      and p.role in ('admin', 'kepala_sekolah', 'petugas_tu')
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
