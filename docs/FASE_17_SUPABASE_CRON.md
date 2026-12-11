# Presisi7: Scheduler Alpa di Supabase (pg_cron)

Status per 11 Desember 2026. Pemicu utama alpa harian dipindahkan dari GitHub Actions ke Supabase `pg_cron` agar tidak bergantung pada scheduler GitHub yang bisa tertunda atau terlewat.

## Cara kerja

- Ekstensi `pg_cron` diaktifkan pada database.
- Job `presisi7-daily-alpa` berjalan setiap 15 menit:
  ```sql
  select cron.schedule(
    'presisi7-daily-alpa',
    '*/15 * * * *',
    'select public.rpc_mark_daily_alpa();'
  );
  ```
- `rpc_mark_daily_alpa` menulis `presisi7_private.job_runs`, melewati hari libur/tanpa jadwal, memakai cutoff `max(default_alpa_cutoff_time, check_in_end)`, dan tidak menimpa presensi yang sudah ada.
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
- Uji pg_cron dengan jadwal sementara per menit membuktikan job berjalan dan menulis `job_runs` (0 diproses, 9 dilewati karena presensi hari itu sudah lengkap). Jadwal dikembalikan ke `*/15` setelah uji.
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
- Alpa tidak terbentuk → pastikan hari bukan `holiday`/`no_school` dan jadwal kelas aktif.

## GitHub Actions sebagai cadangan manual

Workflow `.github/workflows/alpa-scheduler.yml` sekarang hanya memiliki `workflow_dispatch` (tanpa jadwal). Gunakan hanya bila perlu menjalankan job dari luar Supabase. Workflow itu memanggil Edge Function `mark-daily-alpa` dengan `x-cron-secret`, jadi `CRON_SECRET` di GitHub dan Supabase harus tetap sama.

## Menonaktifkan sementara

```sql
select cron.unschedule('presisi7-daily-alpa');
```

Aktifkan kembali dengan perintah `cron.schedule` di atas.
