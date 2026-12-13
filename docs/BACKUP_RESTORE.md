# Presisi7: Backup dan Restore Database

Status per 13 Desember 2026. Project Supabase saat ini tidak memiliki backup otomatis (`backups list` mengembalikan `backups: []`, `pitr_enabled: false`), jadi backup dilakukan manual.

## Yang perlu dibackup

1. **Database** — skema dan data (termasuk `auth.users`, `public`, `presisi7_private`).
2. **File Storage** — isi bucket `leave-attachments` dan `school-assets`. `pg_dump` **tidak** menyertakan file objek.
3. **Secret dan konfigurasi** — `CRON_SECRET`, environment frontend, dan URL Auth.

## Prasyarat

Binary PostgreSQL portable sudah tersedia di **`G:\000. react_js\pgsql\bin`**. Script `scripts\backup-db.ps1` mendeteksi folder ini otomatis, atau bisa diarahkan dengan `-PgBin`.

Jika nanti dipindahkan, unduh ulang dari EnterpriseDB:

```powershell
$url = 'https://get.enterprisedb.com/postgresql/postgresql-17.12-3-windows-x64-binaries.zip'
$zip = Join-Path $env:TEMP 'pg17-binaries.zip'
Invoke-WebRequest -Uri $url -OutFile $zip
$dest = Join-Path $env:LOCALAPPDATA 'presisi7-pgsql'
New-Item -ItemType Directory -Force $dest | Out-Null
tar -xf $zip -C $dest
```

Jalankan dengan path khusus bila perlu:

```powershell
.\scripts\backup-db.ps1 -PgBin "G:\000. react_js\pgsql\bin"
```

## Membuat backup

1. Buka Supabase Dashboard → **Connect** → **Session pooler**.
2. Salin connection string, ganti `[YOUR-PASSWORD]` dengan password database.
3. Jalankan:

```powershell
.\scripts\backup-db.ps1
```

Script akan meminta connection string (tidak ditampilkan kembali), membuat file `.dump` di `Documents\presisi7-backups`, memverifikasi isinya dengan `pg_restore --list`, lalu menulis checksum `.sha256`.

Alternatif tanpa prompt:

```powershell
$env:SUPABASE_DB_URL = '<session-pooler-url>'
.\scripts\backup-db.ps1
Remove-Item Env:\SUPABASE_DB_URL
```

## Backup file Storage

Gunakan Supabase Dashboard → Storage → pilih bucket → unduh objek, atau Supabase CLI/API. Simpan di folder terpisah dari file `.dump`.

## Restore

Jangan restore langsung ke production. Uji pada project development atau database lokal.

1. Siapkan database kosong.
2. Terapkan skema dari repo:
   ```powershell
   npx supabase db push --db-url "<connection-string-database-tujuan>"
   ```
3. Restore data:
   ```powershell
   & "G:\000. react_js\pgsql\bin\pg_restore.exe" `
     --dbname "<connection-string-database-tujuan>" `
     --data-only --disable-triggers --no-owner --no-privileges `
     "C:\Users\<user>\Documents\presisi7-backups\presisi7-<timestamp>.dump"
   ```
4. Bandingkan jumlah baris tabel penting (`profiles`, `students`, `classes`, `attendance`, `attendance_requests`, `audit_logs`).
5. Restore file Storage ke bucket yang sesuai.
6. Perbarui `VITE_SUPABASE_URL`/`VITE_SUPABASE_ANON_KEY` bila memakai project baru, lalu deploy ulang.

## Verifikasi backup 11 Desember 2026

- File: `C:\Users\jefri\Documents\presisi7-backups\presisi7-20261211-150714.dump`
- Ukuran: 0,74 MB
- SHA256: `c486a8ab36c702795e3431c10864d70ef97d830263e3a8a516f68109f81389b7`
- Checksum tersimpan di file `.dump.sha256` di samping backup.
- `pg_restore --list` berhasil: 761 entri, 65 tabel, mencakup `public`, `presisi7_private`, `auth`, dan `storage`.
- Uji restore data ke cluster PostgreSQL 17.12 sementara berhasil tanpa error. Jumlah baris cocok dengan sumber untuk 11 tabel utama, termasuk `profiles` (13), `students` (9), `attendance` (16), `attendance_events` (31), `audit_logs` (124), dan `job_runs` (2).

Catatan: uji restore memakai skema `auth` tiruan secukupnya. Restore penuh ke project Supabase baru tetap perlu diuji terpisah sebelum benar-benar dibutuhkan.

## Verifikasi backup 13 Desember 2026

- File: `C:\Users\jefri\Documents\presisi7-backups\presisi7-20261213-173830.dump`
- Ukuran: 0,78 MB
- SHA256: `404c270aaf0caae9bc9eb399a158fda1d1dcbe8ab06dc60e996d5d88fc79d831`
- Checksum tersimpan di file `.dump.sha256` di samping backup.
- `pg_restore --list` berhasil: 775 entri TOC, 784 baris daftar.
- Backup diambil lewat connection pooler Supabase (`aws-1-ap-northeast-1.pooler.supabase.com`), karena host `db.<ref>.supabase.co` tidak dapat di-resolve dari jaringan ini.
- Jumlah baris saat backup: `profiles` 29, `students` 23, `classes` 2, `schedules` 3, `academic_years` 2, `attendance` 30, `attendance_events` 46, `attendance_requests` 4, `notifications` 24, `audit_logs` 163, `job_runs` 202.
- Uji restore penuh ke cluster PostgreSQL 17.12 sementara berhasil. Semua tabel utama cocok persis dengan sumber: `profiles` 29, `students` 23, `classes` 2, `schedules` 3, `academic_years` 2, `attendance` 30, `attendance_events` 46, `attendance_requests` 4, `notifications` 24, `audit_logs` 163, `job_runs` 202.
- Satu-satunya error saat restore adalah tiga ekstensi khusus Supabase yang tidak tersedia di cluster lokal (`pg_cron`, `supabase_vault`, dan turunannya). Tidak ada error pada data `public` maupun `presisi7_private`.

## Jadwal dan retensi

- Backup sebelum migrasi besar dan minimal **sekali sebulan**.
- Simpan di folder di luar repo, minimal 3 salinan terakhir.

### Retensi otomatis

`scripts\backup-db.ps1` menghapus backup lama setelah dump baru berhasil diverifikasi. Default `-Keep 3` menyisakan tiga file `.dump` terbaru beserta `.sha256` pasangannya. Hanya nama berpola `presisi7-yyyyMMdd-HHmmss.dump` yang disentuh; file lain di folder dibiarkan.

```powershell
# Simpan 6 backup terakhir
.\scripts\backup-db.ps1 -Keep 6

# Bersihkan folder tanpa membuat dump baru
.\scripts\backup-db.ps1 -PruneOnly -Keep 3
```

Untuk backup rutin, buat Scheduled Task Windows bulanan yang menjalankan perintah di atas dengan `SUPABASE_DB_URL` disimpan sebagai environment variable mesin (bukan di repo). Periksa hasilnya di folder backup dan `Event Viewer` → Task Scheduler.

Logika retensi diuji tanpa database oleh `scripts\test-backup-retention.ps1`, yang juga dijalankan pada CI.

- File backup berisi data pribadi siswa. Jangan unggah ke repositori publik atau layanan tanpa enkripsi.
- Uji restore minimal sekali sebelum tahun ajaran baru.
