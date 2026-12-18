# Presisi7 — Runbook Operasional

Panduan untuk menjalankan Presisi7 setelah aplikasi dipakai harian. Semua perintah dijalankan dari root repo kecuali disebutkan lain.

## 1. Ringkasan arsitektur

| Bagian | Lokasi | Keterangan |
| --- | --- | --- |
| Frontend | Cloudflare Pages `https://presisi7-ejq.pages.dev` | React/Vite statis, env `VITE_SUPABASE_URL` + `VITE_SUPABASE_ANON_KEY` |
| Database + Auth + Storage | Supabase `Presisi7-dev` (`thqtxjbrnkcbdmddeahy`) | RLS aktif, semua mutasi lewat RPC |
| Edge Functions | Supabase | `scan-qr`, `admin-create-user`, `admin-create-master-accounts`, `admin-create-student-accounts`, `admin-account-actions`, `admin-delete-accounts`, `admin-update-account`, `mark-daily-alpa` |
| Scheduler alpa | Supabase pg_cron `presisi7-daily-alpa` | Tiap jam pukul :05 WIB; GitHub Actions hanya cadangan manual |

Service role key **tidak boleh** masuk frontend. Hanya Edge Function yang memakainya.

## 2. Secret yang wajib dipasang

1. Supabase Edge Function secret:

   ```powershell
   supabase secrets set CRON_SECRET="<random-panjang>" --linked
   ```

2. GitHub Actions secret (repo Settings → Secrets and variables → Actions):

   ```powershell
   gh secret set SUPABASE_URL --body "https://thqtxjbrnkcbdmddeahy.supabase.co"
   gh secret set CRON_SECRET --body "<sama dengan secret Supabase>"
   ```

3. Frontend env (Cloudflare Pages → Settings → Environment variables):

   ```
   VITE_SUPABASE_URL=https://thqtxjbrnkcbdmddeahy.supabase.co
   VITE_SUPABASE_ANON_KEY=<anon/publishable key>
   ```

## 3. Scheduler alpa harian

Pemicu utama adalah **Supabase pg_cron**, job `presisi7-daily-alpa`, setiap jam pukul :05 WIB:

```sql
select cron.schedule('presisi7-daily-alpa', '5 * * * *', 'select public.rpc_mark_daily_alpa();');
```

RPC di dalamnya idempoten per `run_id`, melewati hari libur/tanpa jadwal, dan tidak menimpa catatan izin, sakit, alpa, atau bolos yang sudah ada. Cutoff mengikuti `check_out_end` jadwal efektif kelas bila scan pulang diwajibkan; bila tidak, fallback `max(default_alpa_cutoff_time, check_in_end)`. Kelas yang belum melewati cutoff dilewati, jadi perubahan jam pulang tidak perlu mengubah cron. Enrollment tanpa jadwal efektif dilewati (`no_schedule`), bukan dihitung gagal; run yang seluruhnya tanpa jadwal berstatus `skipped`. Menjalankan berkali-kali aman.

Setelah cutoff:

- Siswa yang sama sekali tidak memiliki catatan kehadiran dibuat **alpa**.
- Siswa yang sudah check-in tetapi belum check-out diubah menjadi **bolos**; waktu check-in dipertahankan dan event `auto_bolos` dicatat.
- Siswa dengan izin datang terlambat yang sudah disetujui tetapi belum check-in sampai `partial_at` diubah menjadi **alpa**; bila sudah check-in dalam batas izin lalu tidak check-out, menjadi **bolos**. Siswa yang pengajuan datang terlambatnya masih `pending` dilewati dan tampil `Belum dicatat` di laporan.
- Perubahan hanya dilakukan bila **scan pulang diwajibkan**. Bila scan pulang tidak diwajibkan, siswa yang sudah check-in tetap hadir/terlambat.
- Setiap alpa atau bolos baru mengirim notifikasi in-app ke wali kelas kelas tersebut. Detail jumlah ada di `detail.alpa` dan `detail.bolos` pada `job_runs`.
- Siswa yang sudah menjadi bolos tidak dapat melakukan scan pulang; Admin/Staff TU dapat mengoreksi lewat tab Harian dengan alasan.

- Cek job aktif:
  ```sql
  select jobid, jobname, schedule, active from cron.job;
  ```
- Uji manual langsung dari SQL: `select public.rpc_mark_daily_alpa();`
- GitHub Actions `alpa-scheduler.yml` kini **hanya manual** (`workflow_dispatch`) sebagai cadangan, memanggil Edge Function `mark-daily-alpa` dengan header `x-cron-secret`.
- Detail lengkap ada di `docs/FASE_17_SUPABASE_CRON.md`.

### Monitoring job

```sql
select run_date, job_name, status, processed, skipped, failed, started_at, finished_at, detail
from presisi7_private.job_runs
order by started_at desc
limit 20;
```

Tindak lanjut:

- `status = 'failed'` → cek `detail->>'error'`. `SCHOOL_SETTINGS_MISSING` berarti baris `school_settings` id 1 hilang.
- Tidak ada baris baru beberapa jam pada hari sekolah → cek `cron.job` (`active = true`), `cron.job_run_details`, dan pastikan ekstensi `pg_cron` aktif.
- Alpa tidak terbentuk padahal hari sekolah → pastikan kalender tidak menandai hari itu `holiday`/`no_school` dan jadwal kelas aktif.

### Pembersihan tabel operasional

Job `presisi7-maintenance-cleanup` berjalan Minggu 03:00 UTC dan menghapus `idempotency_keys` > 30 hari, `rate_limits` > 7 hari, `job_runs` > 180 hari, serta pairing kedaluwarsa > 30 hari. Detail di `docs/FASE_17_SUPABASE_CRON.md`.

Uji manual dari mesin lokal:

```powershell
$secret = "<CRON_SECRET>"
Invoke-RestMethod -Method Post `
  -Uri "https://thqtxjbrnkcbdmddeahy.supabase.co/functions/v1/mark-daily-alpa" `
  -Headers @{ "x-cron-secret" = $secret } `
  -ContentType "application/json" -Body '{}' | ConvertTo-Json -Depth 6
```

## 4. Deploy frontend ke Cloudflare Pages

Checklist lengkap ada di `docs/DEPLOY_CHECKLIST.md`. Ringkasnya:

1. Build command `npm run build`, output `dist`.
2. Isi env `VITE_SUPABASE_URL` dan `VITE_SUPABASE_ANON_KEY`. Untuk build lokal, nilai diambil dari `.env.local`; untuk Git integration, isi di Cloudflare Pages → Settings → Environment variables (Production dan Preview).
3. Pastikan `public/_redirects` berisi `/* /index.html 200` agar route React (mis. `/laporan`) tidak 404 saat refresh.
4. Deploy lewat PowerShell (Wrangler). Nama project adalah `presisi7`, sedangkan domain produksinya `presisi7-ejq.pages.dev`:

```powershell
npx wrangler login
npx wrangler pages project create presisi7 --production-branch main
npx wrangler pages deploy dist --project-name presisi7 --branch main
```

Atau satu perintah yang sekaligus menjalankan typecheck, lint, test, build, deploy, dan verifikasi header/route:

```powershell
.\scripts\deploy-cloudflare.ps1
```

5. URL produksi saat ini: `https://presisi7-ejq.pages.dev`.
6. Setelah domain final ditentukan, isi di Supabase → Authentication → URL Configuration:
   - **Site URL**: `https://presisi7-ejq.pages.dev`
   - **Redirect URLs**: `https://presisi7-ejq.pages.dev/**` dan `http://localhost:5173/**` untuk pengembangan.

Catatan LAN: kamera scanner butuh HTTPS atau `localhost`. Membuka lewat `http://192.168.x.x` membuat kamera diblokir browser; gunakan input token manual atau akses lewat HTTPS.

### Stasiun scanner

- **Webcam**: pilih kamera yang benar dari dropdown **Kamera**. Di ponsel, gunakan tombol **Ganti kamera** untuk berpindah depan/belakang. Jika QR tetap tidak terbaca, aktifkan **Mode kompatibilitas** (memaksa ZXing, bukan BarcodeDetector native), pastikan tidak ada aplikasi lain yang memakai kamera, dan dekatkan kartu sampai fokus.
- **Layar penuh**: tombol **Layar penuh** membesarkan kamera dan hasil scan untuk monitor eksternal atau smart TV. Gunakan **Keluar** atau `Escape` untuk kembali.
- **TV/kiosk**: saat kamera aktif, aplikasi meminta **wake lock** agar layar tidak tidur (bila browser mendukung). Mode scan terakhir juga diingat.
- **Performa**: setelah QR terbaca, kamera dipause lalu di-resume, bukan dihentikan/dinyalakan ulang, sehingga scan berulang lebih cepat.
- **Scanner USB HID**: set scanner ke mode keyboard/HID dengan suffix **Enter** (Tab juga didukung), layout US, tanpa prefix. Input token otomatis fokus; hasil scan langsung diproses. Gunakan tombol **Fokuskan scanner** bila fokus berpindah.
- Scanner harus memindai **kartu QR Presisi7**. Kartu baru memakai ID token dan kartu lama 64-hex tetap didukung. Barcode NIS 1D belum didukung.
- Detail troubleshooting: `docs/FASE_19_SCANNER_DEVICES.md`.

## 5. Akun dan role

- Admin pertama dibuat lewat `rpc_bootstrap_admin` (sudah dijalankan untuk `jefri@presisi7.com`).
- **Akun master** (Admin, Staff TU, Guru/Wali Kelas) dibuat dari halaman `/akun` memakai email dan password. Password sementara hanya tampil sekali.
- **Akun siswa** dibuat dari halaman `/akun` memakai NIS dan password. Impor `.xlsx` berisi `nis`, `full_name`, `gender`, `password`. Siswa login dengan NIS.
- Akun guru yang sudah dibuat dipilih sebagai wali kelas saat menambah kelas di halaman Kelas.
- Password sementara harus diganti setelah login pertama. Akun master memakai menu **Akun saya**; siswa memakai panel **Keamanan akun** di portal. Aplikasi **memaksa** penggantian lewat halaman `/ganti-password` sebelum menu lain dapat dipakai (detail di `docs/FASE_16_FORCE_PASSWORD.md`).
- Admin dapat mengganti kata sandi akun siswa secara langsung dari dialog edit di halaman Akun. Reset password acak tetap tersedia untuk Guru/Wali Kelas dan Staff TU.
- Password minimal 8 karakter dan maksimal 72 karakter. Tidak ada aturan lain di aplikasi (kata sandi umum, NIS, nama, dan email diperbolehkan). Detail di `docs/FASE_15_PASSWORD_POLICY.md`.
- Jangan pernah memberi role `service_role` ke pengguna aplikasi.

## 6. Kalender dan jadwal

- Halaman **Kalender**: generate hari libur akhir pekan untuk tahun ajaran aktif, tambah libur khusus (rentang tanggal), hapus bila salah.
- Halaman **Jadwal**: atur jam masuk per kelas atau default sekolah; hari tanpa jadwal tidak menghasilkan alpa.
- Perubahan kalender langsung dipakai oleh scanner, persetujuan izin/sakit, dan job alpa.

## 6a. Pengaturan sekolah

Halaman **Pengaturan** hanya untuk Admin. Di sini Admin dapat mengubah:

- Nama dan jenjang sekolah
- Formula tingkat kehadiran
- Jam cutoff alpa cadangan (dipakai hanya bila scan pulang tidak diwajibkan atau jadwal tidak punya jam pulang)
- Batas pengajuan datang terlambat (default 09:00). Setelah lewat, form menampilkan peringatan `batas waktu pengajuan izin datang terlambat maksimal pukul HH.MM` dan server menolak pengajuan.
- Kewajiban scan pulang
- Izin pengajuan mandiri siswa
- Tempat penerbitan laporan, nama, dan NIP Staf TU/Petugas Kesiswaan, Wakasek Kesiswaan, serta Kepala Sekolah

Blok tanda tangan pada unduhan Excel/PDF memakai isian terakhir. Tanggal yang tercetak adalah tanggal unduhan, bukan tanggal laporan. Kolom yang dikosongkan tetap tampil sebagai garis tanda tangan kosong.

Setiap penyimpanan menaikkan versi kebijakan dan tercatat di halaman Audit sebagai `school_settings.update`.

## 6b. Laporan dan koreksi kehadiran

- Halaman **Laporan** menyediakan tab harian, bulanan, dan rentang tanggal.
- Admin dan Staff TU dapat menekan **Input** atau **Koreksi** pada tab Harian untuk membuat atau memperbaiki catatan kehadiran.
- Setiap koreksi wajib memiliki alasan dan tercatat di halaman Audit.
- Petugas piket hanya dapat mengoreksi kehadiran hari ini.
- Pengajuan datang terlambat yang sudah diverifikasi wali kelas tetapi belum disetujui TU/Admin tampil `Belum dicatat` dengan keterangan `Pengajuan izin datang terlambat belum disetujui oleh TU`. Setelah disetujui TU/Admin tampil `Terlambat` dengan keterangan `izin datang terlambat sampai pukul HH.MM`; siswa tanpa check-in sampai batas itu menjadi `alpa`, dan siswa yang check-in lalu tidak check-out menjadi `bolos`.
- Unduhan Excel dan PDF laporan memuat blok tanda tangan berupa tabel tanpa garis/warna: Wakil Kepala Bidang Kesiswaan (kiri atas), tempat/tanggal dan Staf TU/Petugas Kesiswaan (kanan atas), serta Mengetahui / Kepala Sekolah (tengah bawah). Isi nama/NIP diatur di **Pengaturan**.
- Khusus Admin, tab **Rentang tanggal** memiliki panel **Hapus data kehadiran**. Penghapusan mencakup catatan kehadiran dan riwayat scan pada rentang tanggal aktif; bila filter kelas diisi, hanya kelas tersebut yang dihapus, sedangkan tanpa filter kelas berlaku untuk semua kelas. Panel menampilkan dampak lebih dulu, mewajibkan alasan dan frasa `HAPUS DATA KEHADIRAN`, lalu tercatat di Audit (`attendance.delete_range`). Data siswa, kelas, jadwal, kalender, dan pengajuan izin/sakit tidak ikut terhapus. Detail: `docs/FASE_28_DELETE_ATTENDANCE_RANGE.md`.
- Khusus Admin, halaman **Izin & sakit** memiliki panel **Hapus riwayat pengajuan** setelah tanggal filter diisi. Panel memiliki filter khusus status (semua/menunggu/disetujui/ditolak), jenis (semua/izin/sakit), dan kelas yang membatasi penghapusan. Pengajuan yang rentang tanggalnya bersinggungan dengan rentang aktif serta cocok dengan filter dihapus beserta lampirannya; catatan kehadiran tetap ada dengan tautan pengajuan dilepas. Wajib alasan dan frasa `HAPUS DATA PENGAJUAN`, lalu tercatat di Audit (`attendance_request.delete_range`). Detail: `docs/FASE_29_DELETE_REQUEST_RANGE.md`.
- Tabel rekap kehadiran harian dan bulanan menampilkan maksimal 50 baris per halaman dengan navigasi halaman; ringkasan KPI dan unduhan tetap mencakup seluruh siswa pada filter aktif. Tombol unduhan `.xlsx` dan PDF hanya di panel filter laporan bulanan.

## 6c. Notifikasi dalam aplikasi

- Lonceng di topbar tersedia untuk semua role dan menampilkan jumlah belum dibaca.
- Pengajuan baru memberi tahu Admin, Staff TU, dan wali kelas; hasil review memberi tahu siswa dan wali kelas.
- Siswa yang tercatat alpa atau bolos memberi tahu wali kelas kelasnya. Notifikasi hanya dibuat untuk catatan baru (10 menit terakhir) agar pemulihan backup tidak membanjiri lonceng.
- Klik notifikasi membuka halaman terkait dan menandainya sudah dibaca.
- Notifikasi hanya dapat dibaca pemiliknya; klien tidak dapat menulis langsung ke tabel.
- Detail teknis dan kriteria verifikasi ada di `docs/FASE_10_NOTIFICATIONS.md`.

## 7. Rutinitas pemeliharaan

| Frekuensi | Tindakan |
| --- | --- |
| Harian | Cek dashboard (pengajuan menunggu, rekap hari ini) dan job alpa di `job_runs` |
| Mingguan | Cek `audit_logs` untuk aksi admin tak terduga; pastikan device pairing hanya perangkat dikenal |
| Bulanan | Rotate device secret dari halaman Perangkat bila ada perangkat hilang; review token QR kedaluwarsa |
| Per semester | Buat tahun ajaran baru, impor siswa, generate kalender, cetak ulang kartu QR kelas |

## 8. Backup dan pemulihan

- Project ini **tidak** memiliki backup otomatis dan PITR nonaktif. Gunakan `scripts\backup-db.ps1` untuk dump terverifikasi (checksum + `pg_restore --list`):

  ```powershell
  $env:SUPABASE_DB_URL = '<session-pooler-url>'
  .\scripts\backup-db.ps1
  Remove-Item Env:\SUPABASE_DB_URL
  ```

- Retensi default menyimpan 3 backup terbaru. Ubah dengan `-Keep <n>`; bersihkan folder tanpa membuat dump baru memakai `-PruneOnly`.
- Simpan file backup di luar repo (jangan commit, sudah tercakup `.gitignore` bila diletakkan di root dengan pola yang sesuai).
- Uji restore di project terpisah, bukan di `Presisi7-dev`. Prosedur lengkap: `docs/BACKUP_RESTORE.md`.

## 9. Troubleshooting cepat

| Gejala | Cek |
| --- | --- |
| Login gagal | Env frontend, status user di Auth, Site URL/Redirect URLs |
| Scan gagal `DEVICE_NOT_PAIRED` | Halaman Perangkat, pairing ulang browser |
| Scan gagal `TOKEN_REVOKED` | Cetak ulang kartu dari halaman QR (token lama sengaja dicabut) |
| Pengajuan ditolak `OVERLAP` | Sudah ada pengajuan izin/sakit aktif pada rentang tanggal itu |
| Pengajuan siswa ditolak | `school_settings.allow_student_leave_request` harus `true` |
| Rekap kosong | Rentang tanggal, filter kelas, dan pastikan ada catatan kehadiran |
