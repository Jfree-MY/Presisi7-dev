# Presisi7: Kesiapan Produksi

Status per 11 Desember 2026. Pemeriksaan akhir sebelum rilis: sinkronisasi migrasi, objek database, keamanan, kualitas kode, dan dokumentasi.

## Hasil pemeriksaan

### Database

| Item | Hasil |
| --- | --- |
| Migrasi lokal vs remote | 47 migrasi sejajar (`0001`–`0047`) |
| RLS | Aktif di semua tabel `public`; `anon` tanpa hak tabel |
| Grant tulis | Tidak ada insert/update/delete langsung untuk `authenticated` |
| Skema privat | `presisi7_private` tidak dapat diakses `anon`/`authenticated` |
| Fungsi trigger | `EXECUTE` dicabut dari `anon`/`authenticated` (migrasi 0041) |
| Trigger aktif | Append-only, `set_updated_at`, notifikasi, validasi enrollment semua `ENABLED` |
| Realtime | `notifications` terdaftar di publikasi `supabase_realtime` |
| Data sekolah | `school_settings` id=1 utuh (`SMK NEGERI 7 PANDEGLANG`, `policy_version=2`) |
| Smoke test database | 16 file di `supabase/tests/database` lulus (transaksi + rollback) |
| Grant fungsi | `anon`/`PUBLIC` tanpa `EXECUTE`, helper `presisi7_private` tertutup untuk `authenticated`, semua `SECURITY DEFINER` memakai `search_path` (smoke test `function_grants_smoke.sql`) |

### Edge Function

- Semua function admin memakai `verify_jwt = true`, memanggil `auth.getUser(token)`, dan memastikan profil pemanggil `role = 'admin'` serta aktif.
- `scan-qr` mewajibkan bearer token dan memvalidasi secret perangkat.
- `mark-daily-alpa` memakai `verify_jwt = false` dan header `x-cron-secret` dengan perbandingan waktu-konstan.

### Frontend

- Semua halaman dimuat bertahap (`React.lazy` + `Suspense`); entry utama ± 18,64 kB.
- Error boundary global, error element router, dan pemulihan `vite:preloadError`.
- Tautan lewati navigasi dan `aria-current` pada menu aktif.
- Redirect login: admin/staff ke `/dashboard`, siswa ke `/portal`; siswa yang membuka dashboard dialihkan ke portal.

### Produksi

- Frontend: **Cloudflare Pages** `https://presisi7-ejq.pages.dev` (project `presisi7`), deploy manual dengan Wrangler.
- Verifikasi 11 Desember 2026: asset build cocok dengan `dist` lokal, deep link `/dashboard` dan `/ganti-password` mengembalikan `200`, dan E2E terhadap produksi lulus 14 langkah dengan 0 console error serta 0 respons gagal.
- Auth URL Configuration sudah memuat domain Cloudflare.
- Scheduler alpa: **Supabase pg_cron** job `presisi7-daily-alpa` setiap jam pukul :05 WIB. Cutoff mengikuti `check_out_end` jadwal efektif; `default_alpa_cutoff_time` hanya fallback. Uji sementara per menit berhasil menulis `job_runs`; jadwal dikembalikan ke per jam. GitHub Actions hanya cadangan manual.
- Dashboard admin/TU menampilkan kartu **Scheduler otomatis** (RPC `rpc_scheduler_health`) untuk alpa harian dan pembersihan mingguan, lengkap dengan badge status dan detail run terakhir.
- Pembersihan operasional: job `presisi7-maintenance-cleanup` Minggu 03:00 UTC; smoke test `maintenance_cleanup_smoke.sql` lulus.
- Security headers dan CSP aktif; E2E, ekspor Excel/PDF, serta scanner diverifikasi tanpa console error.

### Kualitas kode

| Perintah | Hasil |
| --- | --- |
| `npm run typecheck` | Lulus |
| `npm run lint` | Lulus |
| `npm test` | 95 test, 13 file, lulus |
| `npm run build` | Lulus |
| `npm audit --omit=dev` | 0 kerentanan |
| `npm run test:e2e` (produksi Cloudflare Pages) | 14 langkah, 0 console error, 0 respons gagal |
| Audit aksesibilitas (axe) | 0 pelanggaran WCAG A/AA pada 8 halaman + scanner dan 3 dialog/panel |
| CI | `.github/workflows/ci.yml` menjalankan typecheck, lint, test, dan build |

### Dokumentasi

- `README.md` memuat daftar migrasi hingga `0047` dan status implementasi terbaru.
- `docs/DEPLOY_CHECKLIST.md`, `docs/OPERASIONAL.md`, dan catatan fase `FASE_2`–`FASE_19` tersedia.

## Langkah manual yang tersisa

1. Backup pertama sudah dibuat dan diuji restore (lihat `docs/BACKUP_RESTORE.md`). Jadwalkan backup rutin bulanan dan simpan di luar repo.
2. Deploy ulang Edge Function setiap kali kodenya berubah.
3. Deploy ulang frontend dengan `npx wrangler pages deploy dist --project-name presisi7 --branch main` setiap ada perubahan.
4. Tinjau `job_runs` dan audit secara berkala untuk memastikan scheduler tetap berjalan.

Tidak ada fitur inti yang belum diimplementasikan. Proyek siap mengikuti `docs/DEPLOY_CHECKLIST.md`.
