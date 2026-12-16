# Presisi7: Scheduler Alpa di Supabase (pg_cron)

Status per 16 Desember 2026. Pemicu utama alpa harian dipindahkan dari GitHub Actions ke Supabase `pg_cron` agar tidak bergantung pada scheduler GitHub yang bisa tertunda atau terlewat.

## Cara kerja

- Ekstensi `pg_cron` diaktifkan pada database.
- Job `presisi7-daily-alpa` berjalan setiap jam pukul :05 WIB:
  ```sql
  select cron.schedule(
    'presisi7-daily-alpa',
    '5 * * * *',
    'select public.rpc_mark_daily_alpa();'
  );
  ```
- `rpc_mark_daily_alpa` menulis `presisi7_private.job_runs`, melewati hari libur/tanpa jadwal, dan tidak menimpa izin/sakit/alpa/bolos yang sudah ada. Enrollment tanpa jadwal efektif dihitung sebagai `skipped` dan `no_schedule`, bukan `failed`; bila seluruh enrollment tidak punya jadwal, status run menjadi `skipped`.
- Cutoff mengikuti `check_out_end` jadwal efektif per kelas bila `require_checkout_scan = true`. Bila checkout tidak diwajibkan atau jadwal tidak punya jam pulang, dipakai fallback `max(default_alpa_cutoff_time, check_in_end)`. Kelas yang cutoff-nya belum lewat dilewati, sehingga cron tidak perlu diubah saat jam pulang berubah.
- Siswa tanpa catatan kehadiran dibuat `alpa`. Siswa yang sudah check-in tetapi belum check-out sampai cutoff diubah menjadi `bolos`, dengan waktu check-in dipertahankan dan event `auto_bolos`. Bila checkout tidak diwajibkan, siswa yang sudah check-in tetap `hadir`/`terlambat`.
- Setiap alpa atau bolos baru mengirim notifikasi in-app ke wali kelas. Detail `alpa` dan `bolos` tersedia di `job_runs.detail`.
- RPC menerima parameter opsional `p_now` untuk pengujian database; pemanggilan cron tanpa parameter memakai waktu server.
- Job berjalan sebagai `postgres`, sehingga pengecekan internal RPC (`current_user in ('postgres','supabase_admin')`) terpenuhi tanpa secret HTTP.

## Verifikasi

- Job aktif terlihat di `cron.job`:
  ```sql
  select jobid, jobname, schedule, active from cron.job;
  ```
- Uji langsung:
  ```sql
  select public.rpc_mark_daily_alpa();
  ```
- Uji pg_cron dengan jadwal sementara per menit membuktikan job berjalan dan menulis `job_runs` (0 diproses, 9 dilewati karena presensi hari itu sudah lengkap). Jadwal dikembalikan ke per jam setelah uji.
- Log eksekusi (jika `cron.log_run = on`):
  ```sql
  select jobid, status, return_message, start_time, end_time
  from cron.job_run_details
  order by start_time desc
  limit 20;
  ```

## Monitoring

```sql
select run_date, job_name, status, processed, skipped, failed, started_at, finished_at, detail
from presisi7_private.job_runs
order by started_at desc
limit 20;
```

Tindak lanjut:
- Tidak ada baris baru beberapa jam pada hari sekolah → cek `cron.job` (`active = true`) dan `cron.job_run_details`.
- `status = 'failed'` → cek `detail->>'error'`.
- Alpa tidak terbentuk → pastikan hari bukan `holiday`/`no_school`, jadwal kelas aktif, dan jam pulang kelas sudah lewat. Cek `detail` pada `job_runs` untuk melihat `skipped`.

## GitHub Actions sebagai cadangan manual

Workflow `.github/workflows/alpa-scheduler.yml` sekarang hanya memiliki `workflow_dispatch` (tanpa jadwal). Gunakan hanya bila perlu menjalankan job dari luar Supabase. Workflow itu memanggil Edge Function `mark-daily-alpa` dengan `x-cron-secret`, jadi `CRON_SECRET` di GitHub dan Supabase harus tetap sama.

## Pembersihan berkala

Job `presisi7-maintenance-cleanup` berjalan setiap Minggu 03:00 UTC:

```sql
select cron.schedule(
  'presisi7-maintenance-cleanup',
  '0 3 * * 0',
  'select presisi7_private.run_maintenance_cleanup();'
);
```

Retensi:
- `idempotency_keys`: 30 hari
- `rate_limits`: 7 hari
- `job_runs`: 180 hari
- `device_pairings`: pairing kedaluwarsa/terpakai lebih dari 30 hari

Uji `supabase/tests/database/maintenance_cleanup_smoke.sql` menyisipkan data lama, menjalankan fungsi, dan memastikan keempat tabel dibersihkan.

## Panel di dashboard

- RPC `rpc_scheduler_health()` (khusus admin/TU) mengembalikan status dua job `pg_cron`: alpa harian dan pembersihan mingguan, beserta run terakhir dan waktu server.
- Dashboard menampilkan kartu **Scheduler otomatis** dengan dua baris:
  - **Alpa harian** memakai `job_runs` dan badge:
    - hijau: job aktif dan run terakhir masih segar,
    - kuning: belum ada run, run terlambat (>90 menit), atau sebagian gagal,
    - merah: job hilang/nonaktif atau run terakhir gagal.
  - **Pembersihan mingguan** memakai `cron.job_run_details` dan badge:
    - hijau: run terakhir `succeeded` dalam 8 hari terakhir,
    - kuning: belum pernah berjalan atau run terakhir lebih dari 8 hari,
    - merah: job hilang/nonaktif atau run terakhir gagal.
- Data diperbarui otomatis setiap 60 detik.
- Smoke test `supabase/tests/database/scheduler_health_smoke.sql` memverifikasi akses admin, penolakan siswa, keberadaan kedua job, dan grant `anon`.

## Menonaktifkan sementara

```sql
select cron.unschedule('presisi7-daily-alpa');
```

Aktifkan kembali dengan perintah `cron.schedule` di atas.
