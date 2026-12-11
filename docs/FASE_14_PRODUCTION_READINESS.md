# Presisi7: Kesiapan Produksi

Status per 11 Desember 2026. Pemeriksaan akhir sebelum rilis: sinkronisasi migrasi, objek database, keamanan, kualitas kode, dan dokumentasi.

## Hasil pemeriksaan

### Database

| Item | Hasil |
| --- | --- |
| Migrasi lokal vs remote | 42 migrasi sejajar (`0001`–`0042`) |
| RLS | Aktif di semua tabel `public`; `anon` tanpa hak tabel |
| Grant tulis | Tidak ada insert/update/delete langsung untuk `authenticated` |
| Skema privat | `presisi7_private` tidak dapat diakses `anon`/`authenticated` |
| Fungsi trigger | `EXECUTE` dicabut dari `anon`/`authenticated` (migrasi 0041) |
| Trigger aktif | Append-only, `set_updated_at`, notifikasi, validasi enrollment semua `ENABLED` |
| Realtime | `notifications` terdaftar di publikasi `supabase_realtime` |
| Data sekolah | `school_settings` id=1 utuh (`SMK NEGERI 7 PANDEGLANG`, `policy_version=2`) |
| Smoke test database | 12 file di `supabase/tests/database` lulus (transaksi + rollback) |

### Edge Function

- Semua function admin memakai `verify_jwt = true`, memanggil `auth.getUser(token)`, dan memastikan profil pemanggil `role = 'admin'` serta aktif.
- `scan-qr` mewajibkan bearer token dan memvalidasi secret perangkat.
- `mark-daily-alpa` memakai `verify_jwt = false` dan header `x-cron-secret` dengan perbandingan waktu-konstan.

### Frontend

- Semua halaman dimuat bertahap (`React.lazy` + `Suspense`); entry utama ± 18,64 kB.
- Error boundary global, error element router, dan pemulihan `vite:preloadError`.
- Tautan lewati navigasi dan `aria-current` pada menu aktif.
- Redirect login: admin/staff ke `/dashboard`, siswa ke `/portal`; siswa yang membuka dashboard dialihkan ke portal.

### Kualitas kode

| Perintah | Hasil |
| --- | --- |
| `npm run typecheck` | Lulus |
| `npm run lint` | Lulus |
| `npm test` | 63 test, 10 file, lulus |
| `npm run build` | Lulus |
| `npm audit --omit=dev` | 0 kerentanan |
| `npm run test:e2e` (preview produksi) | 13 langkah, 0 console error, 0 respons gagal |
| CI | `.github/workflows/ci.yml` menjalankan typecheck, lint, test, dan build |

### Dokumentasi

- `README.md` memuat daftar migrasi hingga `0041` dan status implementasi terbaru.
- `docs/DEPLOY_CHECKLIST.md`, `docs/OPERASIONAL.md`, dan catatan fase `FASE_2`–`FASE_16` tersedia.

## Langkah manual yang tersisa

1. Set **Minimum password length** = 8 di dashboard Supabase (Authentication → Providers → Email). Leaked Password Protection native bersifat opsional karena hanya tersedia di paket Pro; penggantinya ada di aplikasi.
2. Isi environment produksi: `VITE_SUPABASE_URL` dan `VITE_SUPABASE_ANON_KEY`.
3. Pasang `CRON_SECRET` dan aktifkan workflow scheduler.
4. Deploy ulang Edge Function yang berubah.
5. Jalankan smoke test setelah deploy memakai akun nyata.

Tidak ada fitur inti yang belum diimplementasikan. Proyek siap mengikuti `docs/DEPLOY_CHECKLIST.md`.
