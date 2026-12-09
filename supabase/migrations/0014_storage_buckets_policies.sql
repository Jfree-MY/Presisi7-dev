-- Presisi7 | Fase 2 | Migration 0014
-- Storage buckets and policies. Attachments are private, addressed by random
-- object names under the uploader's auth uid, and never exposed to the head of
-- school. School assets are public to read and admin-only to mutate.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values
  (
    'leave-attachments',
    'leave-attachments',
    false,
    2097152,
    array['image/jpeg', 'image/png', 'application/pdf']
  ),
  (
    'school-assets',
    'school-assets',
    true,
    5242880,
    array['image/jpeg', 'image/png', 'image/webp']
  )
on conflict (id) do update
set public = excluded.public,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "leave_attachments_upload_own" on storage.objects;
create policy "leave_attachments_upload_own"
on storage.objects
for insert
to authenticated
with check (
  bucket_id = 'leave-attachments'
  and (storage.foldername(name))[1] = (select auth.uid())::text
  and public.get_my_role() in ('admin', 'petugas_tu', 'wali_kelas', 'siswa')
);

drop policy if exists "leave_attachments_read_own_or_staff" on storage.objects;
create policy "leave_attachments_read_own_or_staff"
on storage.objects
for select
to authenticated
using (
  bucket_id = 'leave-attachments'
  and (
    (storage.foldername(name))[1] = (select auth.uid())::text
    or public.is_admin_or_tu()
  )
);

drop policy if exists "leave_attachments_update_own" on storage.objects;
create policy "leave_attachments_update_own"
on storage.objects
for update
to authenticated
using (
  bucket_id = 'leave-attachments'
  and (storage.foldername(name))[1] = (select auth.uid())::text
  and public.get_my_role() in ('admin', 'petugas_tu', 'wali_kelas', 'siswa')
)
with check (
  bucket_id = 'leave-attachments'
  and (storage.foldername(name))[1] = (select auth.uid())::text
  and public.get_my_role() in ('admin', 'petugas_tu', 'wali_kelas', 'siswa')
);

drop policy if exists "school_assets_public_read" on storage.objects;
create policy "school_assets_public_read"
on storage.objects
for select
to public
using (bucket_id = 'school-assets');

drop policy if exists "school_assets_admin_insert" on storage.objects;
create policy "school_assets_admin_insert"
on storage.objects
for insert
to authenticated
with check (bucket_id = 'school-assets' and public.is_admin());

drop policy if exists "school_assets_admin_update" on storage.objects;
create policy "school_assets_admin_update"
on storage.objects
for update
to authenticated
using (bucket_id = 'school-assets' and public.is_admin())
with check (bucket_id = 'school-assets' and public.is_admin());

drop policy if exists "school_assets_admin_delete" on storage.objects;
create policy "school_assets_admin_delete"
on storage.objects
for delete
to authenticated
using (bucket_id = 'school-assets' and public.is_admin());
