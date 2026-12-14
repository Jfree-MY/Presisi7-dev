-- Presisi7 | Migration 0058
-- Wali kelas perlu membuka lampiran pengajuan siswa kelas binaannya saat
-- memverifikasi. Bucket tetap privat; akses diberikan hanya jika lampiran
-- tersebut memang milik pengajuan siswa di kelas yang ia bina.

create or replace function presisi7_private.can_read_leave_attachment(p_name text)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select exists (
    select 1
    from public.attendance_requests r
    where r.attachment_path = p_name
      and public.is_homeroom_student(r.student_id)
  );
$$;

revoke all on function presisi7_private.can_read_leave_attachment(text) from public, anon;
grant execute on function presisi7_private.can_read_leave_attachment(text) to authenticated;

drop policy if exists "leave_attachments_read_homeroom" on storage.objects;
create policy "leave_attachments_read_homeroom"
on storage.objects
for select
to authenticated
using (
  bucket_id = 'leave-attachments'
  and presisi7_private.can_read_leave_attachment(name)
);
