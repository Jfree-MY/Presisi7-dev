# Presisi7 — Fase 2 Progress

## Environment

- Project Supabase aktif: **Presisi7-dev** (`thqtxjbrnkcbdmddeahy`).
- `db_Presisi7` (`ygpsmxepdpowaxztjqhb`) masih kosong dan tidak dipakai oleh
  `.env.local`/CLI. Jangan menerapkan migrasi ke sana tanpa keputusan eksplisit.
- Supabase CLI ter-link ke `Presisi7-dev` (`supabase/.temp/project-ref`).

## Fase 1 exit check

`supabase/tests/database/schema_invariants.sql` berhasil dijalankan pada
Supabase SQL Editor dan diulang melalui CLI setelah Fase 2:
`Success. No rows returned`.

## Status migrasi

| Migration | Status | Isi |
|---|---|---|
| `0001_extensions_enums_core.sql` | Applied | Enum, 14 tabel inti, indeks awal. |
| `0002_integrity_indexes_triggers.sql` | Applied | `updated_at`, append-only, helper role. |
| `0003_rls_grants_policies.sql` | Applied | RLS, grant minimum, policy baca per role. |
| `0004_enrollment_effectivity.sql` | Applied | `effective_from`/`effective_to`, anti-overlap, resolver lookup. |
| `0005_private_helpers_and_integrity.sql` | Applied | Schema `presisi7_private`, idempotency, rate limit, pairing, job run, constraint bolos, exclusion request overlap. |
| `0006_rpc_scan_qr_attendance.sql` | Applied | Scan QR check-in/check-out transaksional. |
| `0007_rpc_manual_attendance.sql` | Applied | Input manual dan koreksi dengan batas piket. |
| `0008_rpc_attendance_requests.sql` | Applied | Submit dan review izin/sakit. |
| `0009_rpc_qr_device.sql` | Applied | QR lifecycle, pairing, revoke/rotate device. |
| `0010_rpc_daily_alpa_summary.sql` | Applied | Job alpa idempotent dan agregat role-safe. |
| `0011_rpc_bootstrap_admin.sql` | Applied | Bootstrap admin sekali pakai. |
| `0012_security_hardening.sql` | Applied | Cabut execute `rls_auto_enable`, default privilege private schema. |
| `0013_read_rpcs_and_fk_indexes.sql` | Applied | Index FK yang dipakai query/RLS, daftar perangkat dan metadata token QR tanpa hash. |
| `0014_storage_buckets_policies.sql` | Applied | Bucket `leave-attachments` privat dan `school-assets` publik, policy upload/baca sesuai role. |
| `0015_rpc_audit_logs.sql` | Applied | RPC audit log dengan subset role, tanpa grant SELECT langsung ke tabel. |
| `0016_rpc_master_data.sql` | Applied | RPC tahun ajaran, kelas, siswa, dan aktivasi/nonaktivasi siswa. |
| `0017_fix_create_class_signature.sql` | Applied | Signature `p_grade_level integer` agar cocok dengan payload JSON. |
| `0018_rpc_list_staff.sql` | Applied | Daftar staf aktif untuk picker wali kelas tanpa membuka kolom role. |
| `0019_wali_deletes_import.sql` | Applied | Email staf, soft delete wali, hapus kelas/siswa aman, impor siswa massal. |
| `0020_rpc_update_student.sql` | Applied | Edit identitas siswa dan pindah kelas dengan enrollment efektif. |
| `0021_rpc_schedule.sql` | Applied | Simpan dan nonaktifkan jadwal kelas/default per hari. |
| `0022_rpc_default_schedule.sql` | Applied | Entry point jadwal default sekolah tanpa mengirim UUID kosong. |
| `0023_rpc_calendar.sql` | Applied | Libur akhir pekan otomatis, libur custom, dan hapus entri kalender. |
| `0024_fix_holiday_count.sql` | Applied | Perbaikan hitungan insert/skip libur custom. |
| `0025_rpc_qr_status.sql` | Applied | Status QR per siswa, termasuk siswa tanpa token, untuk halaman QR. |

## Data operasional

- Profil admin pertama sudah dibuat untuk akun Supabase Auth
  `jefri@presisi7.com` melalui `rpc_bootstrap_admin('Jefri')`.
- Belum ada tahun ajaran, kelas, siswa, jadwal, perangkat, atau token produksi.
  Data tersebut diisi pada Fase 4 melalui UI/admin, bukan seed hardcoded.
- Edge Functions terpasang di `Presisi7-dev`: `scan-qr`,
  `admin-create-user`, dan `mark-daily-alpa`.
- `CRON_SECRET` tersimpan sebagai Supabase secret dan di
  `supabase/functions/.env` (gitignored). Rotasi dilakukan lewat
  `supabase secrets set CRON_SECRET=...`.

## Verifikasi yang sudah lulus

- `npm run typecheck`, `npm run lint`, `npm test`, `npm run build`.
- `supabase db advisors --linked`: tidak ada temuan level ERROR. Peringatan
  tersisa adalah RPC `SECURITY DEFINER` yang memang menjadi API resmi dan
  `auth_leaked_password_protection` (aktifkan di dashboard Auth). Semua foreign
  key yang dipakai query/RLS sudah memiliki index; temuan `unused_index` hanya
  karena database dev masih kosong.
- `supabase/tests/database/schema_invariants.sql`.
- `supabase/tests/database/rls_matrix.sql` (transaksi + rollback): keenam role
  diuji pada profil, kelas, siswa, enrollment, attendance, event, request,
  audit, device, dan token. Termasuk penolakan DML langsung, kolom rahasia,
  serta subset audit untuk TU.
- Edge Functions diuji langsung pada project dev:
  - `mark-daily-alpa` dengan `CRON_SECRET` mengembalikan `ALPA_JOB_COMPLETED`.
  - `scan-qr` menolak token/perangkat tak sah dengan envelope konsisten.
  - `admin-create-user` membuat akun, mengembalikan password sekali, lalu
    rollback data uji dijalankan.
- `supabase/tests/database/master_data_smoke.sql` (transaksi + rollback):
  tahun ajaran, kelas, siswa, replay idempotency, konflik NIS, penutupan
  enrollment saat nonaktif, dan batas role.
- `supabase/tests/database/staff_delete_import_smoke.sql` (transaksi + rollback):
  daftar wali dengan email, impor siswa campuran sukses/gagal, konflik hapus
  kelas berisi siswa, hapus siswa massal dengan item terlewat, dan soft delete
  wali yang melepas kelas.
- `supabase/tests/database/schedule_smoke.sql` (transaksi + rollback):
  simpan jadwal, update satu baris aktif, validasi urutan jam, jadwal default,
  batas role, dan nonaktifkan jadwal.
- `supabase/tests/database/calendar_smoke.sql` (transaksi + rollback):
  generate libur akhir pekan idempotent, libur custom rentang, skip tanggal
  duplikat, hapus entri, batas role, dan hapus libur akhir pekan.
- UI E2E `scripts/e2e-smoke.mjs` dengan Chrome headless: login admin,
  dashboard, navigasi Data Master, validasi dialog dan posisi tengah layar,
  pencarian, navigasi mobile, pembuatan dan nonaktivasi jadwal default,
  libur custom, generate dan hapus libur akhir pekan, status QR, siklus
  pairing perangkat, scan token manual, pembuatan akun wali, kelas dengan
  wali, impor siswa `.xlsx`, edit siswa, filter kelas, pagination 50,
  hapus siswa massal, hapus kelas, dan hapus wali.
- `supabase/tests/database/fase2_rpc_smoke.sql` (transaksi + rollback):
  - QR issue/revoke, scan check-in, replay idempotent, konflik idempotency.
  - Check-in ganda ditolak; check-out otomatis berhasil.
  - Pairing perangkat, redeem, dan revoke.
  - Daftar perangkat dan metadata token QR tidak mengembalikan hash/secret.
  - Piket hanya boleh hari ini dan hadir/terlambat → bolos.
  - Submit/review izin, overlap ditolak, double review ditolak, status hadir
    dilewati saat approval.
  - Agregat role-safe.
  - RLS siswa hanya membaca profil sendiri dan tidak bisa insert attendance.
  - Job alpa membuat satu `alpa` dan idempotent saat dijalankan ulang.

## Catatan implementasi

- Raw QR token, device secret, dan pairing code hanya dikembalikan sekali;
  idempotency menyimpan metadata tanpa secret.
- Request overlap dijaga exclusion constraint, bukan hanya pengecekan aplikasi.
- Constraint `attendance_status_time_consistency` menggantikan constraint lama
  agar `bolos` boleh menyimpan waktu check-in (sesuai aturan piket yang tidak
  boleh mengubah timestamp).
- `attendance.notes` tidak diisi alasan medis; alasan hanya masuk event/audit
  operasional.

## Sisa pekerjaan Fase 2

1. Aktifkan leaked password protection di dashboard Auth.
2. Review threat model untuk setiap RPC dan Edge Function sebelum
   staging/production.
3. Scheduler eksternal yang memanggil `mark-daily-alpa` setiap 15 menit pada
   jam operasional, dengan runbook alert bila job tidak berjalan.
