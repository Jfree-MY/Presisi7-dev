# Presisi7 — Sistem Presensi Sekolah

Baseline implementasi mengikuti **PRD Presisi7 v2.0.0**. Keputusan DEC-01 sampai DEC-06 disetujui dengan rekomendasi default PRD:

| ID | Keputusan implementasi |
|---|---|
| DEC-01 | Satu sesi harian; satu rekap attendance per siswa per tanggal WIB. |
| DEC-02 | Scan masuk setelah `check_in_end` ditolak (`OUTSIDE_CHECKIN_WINDOW`). |
| DEC-03 | Pengajuan izin/sakit retrospektif diperbolehkan dan tetap memerlukan persetujuan. |
| DEC-04 | Akun siswa memakai alias internal Supabase Auth berbasis SHA-256 dari NIS yang dinormalisasi (`trim().toLowerCase()`), format `s-<hex-sha256>@auth.presisi7.invalid`; tidak mengandalkan email delivery. Password awal acak individual. |
| DEC-05 | Notifikasi WA/email di luar rilis inti; desain event/outbox disiapkan pada fase backend. |
| DEC-06 | Satu Supabase project untuk satu sekolah. |

## Stack

React 19, Vite, TypeScript strict, Tailwind CSS v4, shadcn/ui configuration, lucide-react, TanStack Query, React Hook Form, Zod, React Router, Supabase JS. Dependensi scanner, QR generator, chart, dan PDF sudah didaftarkan untuk fase fitur berikutnya.

## Menjalankan frontend

1. Install Node.js 22 LTS atau versi kompatibel.
2. `npm install`
3. `cp .env.example .env.local`
4. Isi `VITE_SUPABASE_URL` dan `VITE_SUPABASE_ANON_KEY` dari Supabase project development.
5. `npm run dev`

Jangan pernah menaruh `SUPABASE_SERVICE_ROLE_KEY`, secret scheduler, QR raw token, atau device secret pada variabel `VITE_*`.

## Menjalankan Supabase lokal

1. Install Docker dan Supabase CLI secara lokal.
2. `supabase start`
3. `supabase db reset`
4. `supabase status` untuk mengambil URL dan anon key lokal, lalu isi `.env.local`.
5. `npm run dev`

Migrasi yang sudah diterapkan pada **Presisi7-dev**:
- `0001_extensions_enums_core.sql`
- `0002_integrity_indexes_triggers.sql`
- `0003_rls_grants_policies.sql`
- `0004_enrollment_effectivity.sql`
- `0005_private_helpers_and_integrity.sql`
- `0006_rpc_scan_qr_attendance.sql`
- `0007_rpc_manual_attendance.sql`
- `0008_rpc_attendance_requests.sql`
- `0009_rpc_qr_device.sql`
- `0010_rpc_daily_alpa_summary.sql`
- `0011_rpc_bootstrap_admin.sql`
- `0012_security_hardening.sql`
- `0013_read_rpcs_and_fk_indexes.sql`
- `0014_storage_buckets_policies.sql`
- `0015_rpc_audit_logs.sql`
- `0016_rpc_master_data.sql`
- `0017_fix_create_class_signature.sql`
- `0018_rpc_list_staff.sql`
- `0019_wali_deletes_import.sql`
- `0020_rpc_update_student.sql`
- `0021_rpc_schedule.sql`
- `0022_rpc_default_schedule.sql`
- `0023_rpc_calendar.sql`
- `0024_fix_holiday_count.sql`
- `0025_rpc_qr_status.sql`
- `0026_rpc_requests_and_reports.sql`
- `0027_rpc_daily_monthly_reports.sql`
- `0028_account_model.sql`
- `0029_account_management.sql`
- `0030_student_account_active.sql`
- `0031_account_delete.sql`
- `0032_student_purge.sql`
- `0033_student_account_filters.sql`
- `0034_class_edit_members.sql`
- `0035_class_integrity_rules.sql`
- `0036_student_request_today_only.sql`
- `0037_request_review_and_filters.sql`
- `0038_school_settings.sql`
- `0039_notifications.sql`
- `0040_notification_recipients.sql`
- `0041_security_hardening.sql`
- `0042_force_password_change.sql`
- `0043_supabase_alpa_scheduler.sql`
- `0044_maintenance_cleanup.sql`
- `0045_scheduler_health.sql`
- `0046_audit_action_index.sql`
- `0047_scheduler_health_cleanup.sql`
- `0048_alpa_after_checkout.sql`
- `0049_alpa_skip_without_schedule.sql`
- `0050_school_branding.sql`
- `0051_branding_anon_id_grant.sql`
- `0052_class_delete_cascade.sql`
- `0053_backup_restore_reset.sql`
- `0054_backup_accounts.sql`
- `0055_qr_reprint_bulk.sql`
- `0056_fix_qr_scan_token_id.sql`
- `0057_request_verification_flow.sql`
- `0058_request_attachment_homeroom.sql`
- `0059_academic_year_wizard.sql`
- `0060_academic_year_existing_target.sql`
- `0061_request_half_day.sql`
- `0062_request_cutoff_late_status.sql`
- `0063_late_arrival_without_scan.sql`
- `0064_request_notification_scope.sql`
- `0065_remove_early_leave_lead.sql`
- `0066_auto_bolos_event_type.sql`
- `0067_auto_bolos_and_notifications.sql`
- `0068_report_signature_block.sql`
- `0069_late_arrival_report_status.sql`
- `0070_delete_attendance_range.sql`
- `0071_delete_attendance_requests_range.sql`
- `0072_delete_range_filters.sql`

`supabase db reset` harus dijalankan pada database development kosong. Jangan menjalankan reset pada production. Migration yang telah diterapkan di production tidak boleh diedit; buat migration baru.

## Status implementasi

**Selesai dan terverifikasi:** struktur Vite/React, strict TypeScript, Supabase client bertipe, auth session provider, route guards, AppShell dengan navigasi mobile, dashboard, Data Master (tahun ajaran, wali kelas, kelas, siswa), wizard tahun ajaran baru dan kenaikan kelas, edit/pindah kelas siswa, jadwal, kalender, kartu QR dan cetak PDF, cetak ulang kartu QR tanpa menerbitkan token baru, aksi massal terbitkan/cetak/cabut kartu QR, ekspor status QR ke CSV, pengelolaan perangkat dengan pairing, scanner kamera dan input token, akun wali kelas dan siswa lewat Edge Function, impor `.xlsx`, filter dan pagination, hapus kelas/wali/siswa massal, portal siswa, pengajuan izin/sakit dengan verifikasi wali kelas lalu keputusan TU/Admin, izin setengah hari (datang terlambat atau pulang lebih awal) dengan jendela scan yang menyesuaikan, batas jam pengajuan datang terlambat yang dapat diatur admin dengan peringatan batas waktu, status laporan izin datang terlambat (`Belum dicatat` sebelum persetujuan TU, `Terlambat` setelah disetujui, `alpa` bila tidak check-in sampai batas izin, `bolos` bila check-in tanpa check-out), status terlambat yang konsisten di laporan, filter admin, audit log, pengaturan sekolah beraudit, hapus kelas beserta data turunannya dengan pratinjau dampak, backup data aplikasi ke ZIP dan pemulihan dari ZIP, reset data dengan akun admin dipertahankan, hapus data kehadiran beserta riwayat scan per rentang tanggal khusus Admin dengan filter kelas, pratinjau dampak, konfirmasi frasa, dan audit, hapus riwayat pengajuan izin/sakit beserta lampirannya per rentang tanggal khusus Admin dengan filter status/jenis/kelas, pelepasan tautan kehadiran, dan audit, rekap harian/bulanan maksimal 50 baris per halaman, presensi manual/koreksi, ekspor laporan harian/bulanan/rentang ke Excel dan PDF, blok tanda tangan laporan berupa tabel tanpa garis/warna (Wakil Kepala Bidang Kesiswaan di kiri atas, tempat/tanggal dan Staf TU/Petugas Kesiswaan di kanan atas, Mengetahui / Kepala Sekolah di tengah bawah) yang diatur Admin, notifikasi in-app realtime, kebijakan password (hanya batas 8-72 karakter), kewajiban ganti password sementara saat login pertama, scheduler alpa harian via Supabase pg_cron, bolos otomatis bagi siswa yang tidak scan pulang beserta notifikasi wali kelas, audit aksesibilitas WCAG A/AA (halaman, dialog, dan scanner), scanner webcam dengan pemilih/penukar kamera depan-belakang, mode layar penuh untuk monitor eksternal/TV, scan pause-resume dan RPC langsung yang lebih responsif, durasi proses dan umpan balik suara scanner, wake lock dan mode scan tersimpan, dukungan scanner QR USB HID, kartu kesehatan scheduler alpa dan pembersihan di dashboard, backup database terverifikasi dengan retensi otomatis, security headers dan CSP, pemuatan bundle bertahap per halaman, serta penanganan error dan pemulihan chunk setelah deploy.

**Kontrak RPC:** lihat [`docs/FASE_2_RPC_CONTRACT.md`](docs/FASE_2_RPC_CONTRACT.md).

**Dokumentasi fase:** [`DEPLOY_CHECKLIST.md`](docs/DEPLOY_CHECKLIST.md), [`OPERASIONAL.md`](docs/OPERASIONAL.md), [`FASE_14_PRODUCTION_READINESS.md`](docs/FASE_14_PRODUCTION_READINESS.md), dan catatan per fase `docs/FASE_*.md`.

**Status kesiapan produksi:** **Minimum password length = 8** dan **pendaftaran publik nonaktif** terverifikasi langsung dari endpoint Auth pada 13–14 Desember 2026 (password 7 karakter ditolak `weak_password`; permintaan signup ditolak dan `disable_signup = true`). Leaked Password Protection native bersifat opsional karena hanya tersedia di paket Pro; penggantinya sudah ada di aplikasi. Tidak ada fitur inti yang belum diimplementasikan.

## Pemeriksaan lokal

```bash
npm run lint
npm run typecheck
npm test
npm run build
npm audit --omit=dev
supabase db query --linked --file supabase/tests/database/schema_invariants.sql
supabase db query --linked --file supabase/tests/database/rls_matrix.sql
supabase db query --linked --file supabase/tests/database/fase2_rpc_smoke.sql
supabase db query --linked --file supabase/tests/database/master_data_smoke.sql
supabase db query --linked --file supabase/tests/database/staff_delete_import_smoke.sql
supabase db query --linked --file supabase/tests/database/schedule_smoke.sql
supabase db query --linked --file supabase/tests/database/calendar_smoke.sql
supabase db query --linked --file supabase/tests/database/daily_monthly_reports_smoke.sql
supabase db query --linked --file supabase/tests/database/requests_reports_smoke.sql
supabase db query --linked --file supabase/tests/database/request_verification_smoke.sql
supabase db query --linked --file supabase/tests/database/request_half_day_smoke.sql
supabase db query --linked --file supabase/tests/database/school_settings_smoke.sql
supabase db query --linked --file supabase/tests/database/report_signature_smoke.sql
supabase db query --linked --file supabase/tests/database/notifications_smoke.sql
supabase db query --linked --file supabase/tests/database/password_change_smoke.sql
supabase db query --linked --file supabase/tests/database/maintenance_cleanup_smoke.sql
supabase db query --linked --file supabase/tests/database/scheduler_health_smoke.sql
supabase db query --linked --file supabase/tests/database/alpa_after_checkout_smoke.sql
supabase db query --linked --file supabase/tests/database/function_grants_smoke.sql
```

Workflow `.github/workflows/ci.yml` menjalankan `typecheck`, `lint`, `test`, dan `build` otomatis pada push ke `main` dan pull request.

UI smoke test memakai Chrome yang sudah terpasang dan dev server yang berjalan:

```powershell
$env:P7_TEST_EMAIL = '<email akun uji>'
$env:P7_TEST_PASSWORD = '<password akun uji>'
node scripts/e2e-smoke.mjs
```

Tambahkan `P7_E2E_MUTATIONS=1` untuk menguji alur sukses membuat tahun
ajaran, kelas, siswa, dan menonaktifkan siswa. Data uji harus dibersihkan
setelahnya karena alur tersebut menulis ke database development.

Smoke test Fase 2 berjalan di dalam transaksi dan selalu `rollback`, jadi aman
dijalankan pada database development. Jangan menjalankan test tersebut pada
production.
