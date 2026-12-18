# Presisi7: Checklist Deploy

Dokumen ini dipakai sebelum dan sesudah rilis frontend, migrasi database, atau Edge Function. Jalankan berurutan dan centang setiap butir.

## 1. Gerbang wajib sebelum deploy

```powershell
npm run typecheck
npm run lint
npm test
npm run build
npm audit --omit=dev
```

Semua perintah harus keluar dengan kode 0. `npm audit` harus melaporkan 0 kerentanan produksi. Unit test saat ini mencakup auth alias, UUID, ringkasan dashboard, ringkasan portal, label audit, validasi presensi manual, format notifikasi, kebijakan password, pembacaan spreadsheet, serta pemulihan kegagalan preload.

Workflow `.github/workflows/ci.yml` menjalankan typecheck, lint, unit test, dan build pada setiap push ke `main` dan pull request. Jangan merge atau deploy bila CI merah.

Smoke test database, dijalankan terhadap project pengembangan:

```powershell
npx supabase db query --linked --file supabase/tests/database/schema_invariants.sql
npx supabase db query --linked --file supabase/tests/database/school_settings_smoke.sql
npx supabase db query --linked --file supabase/tests/database/notifications_smoke.sql
npx supabase db query --linked --file supabase/tests/database/function_grants_smoke.sql
```

Smoke test browser, memakai akun uji Admin:

```powershell
$env:P7_TEST_EMAIL="<email-admin-uji>"
$env:P7_TEST_PASSWORD="<password-admin-uji>"
npm run test:e2e
```

Untuk menguji hasil build produksi, jalankan `npm run preview` di terminal lain lalu:

```powershell
$env:P7_BASE_URL="http://127.0.0.1:4173"
npm run test:e2e
```

Audit aksesibilitas opsional (target 0 pelanggaran di 8 halaman, panel notifikasi, dialog kelas, dan dialog absensi manual):

```powershell
$env:P7_BASE_URL="https://presisi7-ejq.pages.dev"
$env:P7_TEST_EMAIL="<akun-admin-uji>"
$env:P7_TEST_PASSWORD="<password>"
npm run test:a11y
```

Pastikan `consoleErrors` kosong dan `failedResponses` kosong. Jalankan `P7_E2E_MUTATIONS=1` hanya di database pengembangan karena langkah itu menulis jadwal uji.

## 2. Database

1. Pastikan backup terbaru tersedia sebelum migrasi produksi. Prosedur lengkap: `docs/BACKUP_RESTORE.md`.
2. Cek migrasi yang belum diterapkan:
   ```powershell
   npx supabase migration list --linked
   ```
3. Terapkan migrasi:
   ```powershell
   npx supabase db push --linked
   ```
4. Verifikasi objek penting:
   - `school_settings` tetap satu baris dan tidak memiliki grant UPDATE langsung untuk `authenticated`.
   - RPC `rpc_update_school_settings` ada dan hanya dapat dieksekusi `authenticated`.
   - RPC `rpc_manual_or_correct_attendance` masih memakai tanda tangan 7 argumen.
   - Tabel `notifications` mengaktifkan RLS, hanya memberi SELECT kepada `authenticated`, dan terdaftar di publikasi `supabase_realtime`.
   - Trigger `attendance_requests_notify_created`, `attendance_requests_notify_reviewed`, dan `profiles_notify_created` aktif.
   - Trigger append-only pada `audit_logs` dan `attendance_events` aktif.
   - Fungsi trigger (`set_updated_at`, `prevent_append_only_mutation`, `notify_*`) tidak memiliki grant `EXECUTE` untuk `anon`/`authenticated`.
   - Kolom `profiles.must_change_password` ada, dan `authenticated` memiliki grant `SELECT` untuk kolom itu.
   - RPC `rpc_mark_password_changed` ada dan hanya dapat dieksekusi `authenticated`.
   - Ekstensi `pg_cron` aktif dan `cron.job` memuat `presisi7-daily-alpa` dengan jadwal `5 * * * *` dan `active = true`.
   - `cron.job` juga memuat `presisi7-maintenance-cleanup` dengan jadwal `0 3 * * 0` dan `active = true`.
   - RPC `rpc_scheduler_health` ada dan hanya dapat dieksekusi admin/TU.
   - RPC `rpc_attendance_delete_impact(date, date, uuid)` dan `rpc_delete_attendance_range(date, date, text, text, uuid, uuid)` ada dan hanya dapat dieksekusi `authenticated`; keduanya menolak non-Admin.
   - RPC `rpc_request_delete_impact(date, date, text, text, uuid)` dan `rpc_delete_attendance_requests_range(date, date, text, text, uuid, text, text, uuid)` ada dan hanya dapat dieksekusi `authenticated`; keduanya menolak non-Admin.
   - Policy `leave_attachments_delete_admin` pada `storage.objects` ada dan hanya mengizinkan Admin menghapus bucket `leave-attachments`.
   - Security Advisor tidak menampilkan temuan level `ERROR`.
5. Jalankan `schema_invariants.sql`, `school_settings_smoke.sql`, `notifications_smoke.sql`, `password_change_smoke.sql`, `maintenance_cleanup_smoke.sql`, `scheduler_health_smoke.sql`, `alpa_after_checkout_smoke.sql`, `request_half_day_smoke.sql`, `late_arrival_lifecycle_smoke.sql`, `delete_attendance_range_smoke.sql`, `delete_requests_range_smoke.sql`, `delete_range_filters_smoke.sql`, `backup_restore_reset_smoke.sql`, dan `function_grants_smoke.sql`. Semuanya berjalan di dalam transaksi dan diakhiri rollback, jadi tidak mengubah data.

## 3. Edge Function

Deploy seluruh function yang berubah atau baru:

```powershell
npx supabase functions deploy scan-qr --linked
npx supabase functions deploy admin-create-user --linked
npx supabase functions deploy admin-create-master-accounts --linked
npx supabase functions deploy admin-create-student-accounts --linked
npx supabase functions deploy admin-account-actions --linked
npx supabase functions deploy admin-delete-accounts --linked
npx supabase functions deploy admin-update-account --linked
npx supabase functions deploy mark-daily-alpa --linked
```

`mark-daily-alpa` memakai `verify_jwt = false` dan wajib memeriksa header `x-cron-secret`. Function lain memakai JWT.

Pastikan secret berikut terpasang:

```powershell
npx supabase secrets set CRON_SECRET="<random-panjang>" --linked
```

## 4. Konfigurasi Supabase

1. Authentication → URL Configuration:
   - **Site URL** domain produksi.
   - **Redirect URLs** domain produksi dan `http://localhost:5173/**`.
2. Authentication → Providers → Email:
   - **Minimum password length** `8` — terverifikasi 13 Desember 2026: password 7 karakter ditolak dengan `weak_password` (`length`).
   - **Leaked password protection** native hanya tersedia di paket Pro. Jangan diaktifkan selama kebijakan aplikasi ini dipakai. Aplikasi hanya membatasi panjang 8-72 karakter; kata sandi umum, NIS, nama, dan email diperbolehkan (lihat `docs/FASE_15_PASSWORD_POLICY.md`).
   - **Allow new users to sign up** harus **nonaktif**. Akun dibuat Admin lewat aplikasi. Terverifikasi 14 Desember 2026: `disable_signup = true` dan permintaan signup publik ditolak tanpa membuat user.
3. Storage:
   - Bucket `leave-attachments` tetap privat.
   - Cek policy agar siswa hanya mengunggah ke folder miliknya.
4. Scheduler:
   - Ekstensi `pg_cron` aktif dan job `presisi7-daily-alpa` berjalan `5 * * * *` (lihat `docs/FASE_17_SUPABASE_CRON.md`).
   - Workflow `.github/workflows/alpa-scheduler.yml` hanya untuk manual. Bila dipakai, secret repositori `SUPABASE_URL` dan `CRON_SECRET` harus sama dengan Supabase.
5. Realtime:
   - Tabel `notifications` terdaftar di publikasi `supabase_realtime` agar badge diperbarui tanpa memuat ulang.

## 5. Frontend Cloudflare Pages

URL produksi: **`https://presisi7-ejq.pages.dev`** (project Cloudflare `presisi7`).

1. Build command `npm run build`.
2. Output directory `dist`.
3. Environment variables Production dan Preview:
   - `VITE_SUPABASE_URL`
   - `VITE_SUPABASE_ANON_KEY`
4. Pastikan `public/_redirects` berisi `/* /index.html 200`.
5. Deploy manual lewat PowerShell:
   ```powershell
   npx wrangler login
   npx wrangler pages project create presisi7 --production-branch main
   npx wrangler pages deploy dist --project-name presisi7 --branch main
   ```
   Atau gunakan `.\scripts\deploy-cloudflare.ps1` yang menjalankan typecheck, lint, test, build, deploy, lalu memverifikasi `/login`, `/dashboard`, `/ganti-password`, dan header keamanan.
   Build lokal memakai `.env.local`; untuk Git integration isi variable di dashboard.
6. Buka halaman berikut dan pastikan tidak ada error konsol:
   - `/login`
   - `/dashboard`
   - `/laporan`
   - `/pengaturan`
   - `/audit`
7. Pastikan deep link seperti `/dashboard` dan `/ganti-password` mengembalikan `200`, bukan 404.
8. Verifikasi header `Content-Security-Policy` aktif dan fitur berikut tetap berjalan tanpa error konsol:
   - login dan notifikasi realtime,
   - ekspor `.xlsx` dan PDF dari tab Harian/Bulanan,
   - scanner kamera dan pemrosesan token.

## 6. Smoke test setelah deploy

Gunakan akun nyata, bukan akun uji sementara.

### Admin

- Login diarahkan ke `/dashboard`.
- Dashboard menampilkan ringkasan hari ini dan kesiapan data.
- Kartu **Scheduler otomatis** tampil dengan dua badge: alpa harian dan pembersihan mingguan, lengkap dengan waktu run terakhir.
- `/laporan` tab Harian memuat daftar siswa.
- Tombol **Input** atau **Koreksi** membuka dialog presensi manual.
- `/pengaturan` menampilkan nilai sekolah yang benar dan versi kebijakan.
- Simpan satu perubahan kecil, pastikan pesan berhasil muncul, lalu kembalikan nilainya.
- `/audit` menampilkan aksi terbaru dengan label yang benar.
- Lonceng notifikasi menampilkan badge, panel dapat dibuka, dan **Tandai semua** menghapus badge.
- Buat akun siswa dengan password `password123`: harus ditolak. Ulangi dengan password kuat: harus berhasil.
- Buat akun staf baru atau reset password, lalu login dengan password sementara: harus diarahkan ke `/ganti-password` dan tidak bisa membuka menu lain sampai password diganti.

### Staff TU

- Login berhasil dan menu Pengaturan tidak tampil.
- Scanner dan laporan dapat dibuka.
- Koreksi presensi hari ini berhasil.

### Guru atau Wali Kelas

- Login berhasil.
- Hanya melihat kelas binaannya di laporan.
- Tidak melihat tombol koreksi presensi.
- Dapat mengubah kata sandi di **Akun saya**.

### Siswa

- Login memakai NIS diarahkan ke `/portal`.
- Presensi hari ini, jadwal, dan pengajuan mandiri tampil.
- Pengajuan hanya untuk hari ini.
- Notifikasi hasil review muncul di lonceng dan hanya menampilkan milik siswa tersebut.
- Dapat mengganti kata sandi dari portal.

### Scanner dan job harian

- Pairing perangkat baru berhasil dan dapat dicabut.
- Scan QR menghasilkan check-in atau check-out sesuai jadwal.
- Webcam: pilih kamera yang benar; di ponsel gunakan tombol **Ganti kamera** untuk depan/belakang. Jika QR tidak terbaca, coba **Mode kompatibilitas**. Preview dan hasil scan harus muncul tanpa error konsol.
- **Layar penuh**: tombol membuka mode fullscreen/CSS, tampilan membesar, dan tombol **Keluar**/`Escape` kembali normal.
- Mode scan dapat diganti saat kamera aktif dan tersimpan setelah reload; wake lock aktif bila didukung browser.
- Scan berulang terasa responsif: kamera di-pause/resume, bukan dihentikan/dinyalakan ulang. Durasi proses tampil di hasil/riwayat.
- Bunyi sukses/gagal terdengar dan dapat dimatikan lewat centang **Bunyi**.
- Scanner USB HID: input token otomatis fokus; scan kartu QR mengirim token + Enter/Tab dan hasil muncul. Tombol **Fokuskan scanner** mengembalikan fokus.
- Job alpa manual dari SQL:
  ```sql
  select public.rpc_mark_daily_alpa();
  ```
- Job alpa manual lewat Edge Function (cadangan):
  ```powershell
  Invoke-RestMethod -Method Post `
    -Uri "https://<project>.supabase.co/functions/v1/mark-daily-alpa" `
    -Headers @{ "x-cron-secret" = "<secret>" } `
    -ContentType "application/json" -Body '{}'
  ```
- Cek `cron.job`, `job_runs`, dan audit `attendance.auto_alpa`.

## 7. Setelah verifikasi

1. Hapus akun uji, data uji, audit uji, dan idempotency uji dari database pengembangan.
2. Kembalikan nilai `school_settings` bila pengujian mengubahnya.
3. Hapus screenshot atau file ekspor hasil pengujian dari folder repo.
4. Catat tanggal deploy, versi migrasi terakhir, dan hasil smoke test di dokumen rilis.

## 8. Rollback

- Frontend: redeploy build sebelumnya dari Cloudflare Pages.
- Edge Function: deploy ulang versi sebelumnya, atau nonaktifkan function bermasalah.
- Database: migrasi bersifat maju. Jangan menjalankan rollback manual tanpa backup. Jika perubahan harus dibatalkan, siapkan migrasi baru yang membalik perubahan dan uji di project pengembangan lebih dulu.
- Jika audit atau presensi terindikasi rusak, hentikan scheduler alpa sebelum memperbaiki data.
