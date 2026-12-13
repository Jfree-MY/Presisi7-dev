# Presisi7: Audit Keamanan RPC dan RLS

Status per 11 Desember 2026. Audit dijalankan memakai Supabase Security & Performance Advisors ditambah pemeriksaan manual terhadap hak akses tabel, kebijakan RLS, fungsi `SECURITY DEFINER`, storage, dan Edge Function.

## Ringkasan

| Area | Hasil |
| --- | --- |
| Hak akses tabel publik | `anon` tanpa hak apa pun; `authenticated` hanya `SELECT` |
| RLS | Aktif di semua tabel `public`, sebagian besar `FORCE ROW LEVEL SECURITY` |
| Skema privat | `presisi7_private` tidak dapat dipakai `anon` maupun `authenticated` |
| RPC | Semua RPC memakai `SECURITY DEFINER` dengan validasi peran internal |
| Storage | Bucket lampiran privat dan dibatasi folder per pengguna |
| Edge Function | Semua function admin memverifikasi token dan peran `admin` |
| Trigger | Fungsi trigger tidak lagi dapat dieksekusi lewat API |

## Temuan dan tindakan

### 1. Tidak ada akses tulis langsung ke tabel

Seluruh tabel `public` hanya memberi `SELECT` kepada `authenticated`. Insert, update, dan delete hanya terjadi lewat RPC `SECURITY DEFINER` atau Edge Function. Ini mengurangi permukaan serangan karena validasi bisnis dan audit tidak bisa dilewati.

Tindakan: tidak ada perubahan. Dipertahankan sebagai aturan.

### 2. `devices` dan `qr_tokens` tanpa policy RLS

Advisor menandai dua tabel ini karena RLS aktif tanpa policy. Ini disengaja: tabel hanya diakses lewat RPC untuk pairing dan scan. `postgres` memiliki `BYPASSRLS`, sehingga RPC tetap berjalan, sementara `anon` dan `authenticated` tidak punya hak tabel sama sekali.

Tindakan: diterima sebagai desain. Tidak perlu policy baru.

### 3. Fungsi trigger dapat dieksekusi lewat API

Beberapa fungsi trigger (`set_updated_at`, `prevent_append_only_mutation`, dan `notify_*`) masih memakai grant `EXECUTE` bawaan `PUBLIC`. Fungsi trigger tidak dapat dipanggil langsung, tetapi grant tersebut tidak diperlukan.

Tindakan: migrasi `0041_security_hardening.sql` mencabut `EXECUTE` dari `PUBLIC`, `anon`, dan `authenticated`. Trigger tetap berjalan normal karena eksekusi trigger tidak bergantung pada grant pemanggil. Sudah diverifikasi dengan smoke test notifikasi: notifikasi tetap dibuat setelah pencabutan.

### 4. Peringatan `SECURITY DEFINER` pada RPC

Advisor menampilkan 53 RPC yang dapat dieksekusi pengguna login. Ini memang kontrak aplikasi: frontend memanggil RPC lewat `authenticated`. Setiap RPC memeriksa `auth.uid()` dan `get_my_role()` sebelum melakukan perubahan.

Tindakan: diterima. Yang penting adalah guard peran, bukan penghapusan grant.

### 5. Skema `presisi7_private`

`anon` dan `authenticated` tidak memiliki `USAGE` pada skema ini. Fungsi internal seperti `write_audit`, `consume_rate_limit`, dan `notify_user` tidak dapat dijangkau langsung.

Tindakan: grant `EXECUTE` pada fungsi trigger di skema ini juga dicabut di migrasi `0041` sebagai pertahanan berlapis.

### 6. Storage

- `leave-attachments` privat. Policy memakai folder `auth.uid()` sebagai pemilik, dan hanya admin/TU yang dapat membaca lampiran pengguna lain.
- `school-assets` publik untuk logo dan aset sekolah; hanya admin yang dapat menulis.

Tindakan: tidak ada perubahan.

### 7. Edge Function

- `admin-create-user`, `admin-create-student-accounts`, `admin-account-actions`, `admin-delete-accounts`, dan `admin-update-account` memakai `admin.auth.getUser(token)` lalu memastikan profil pemanggil `role = 'admin'` dan aktif.
- `scan-qr` mewajibkan bearer token dan memvalidasi token QR serta rahasia perangkat.
- `mark-daily-alpa` memakai `x-cron-secret` dengan perbandingan waktu-konstan.

Tindakan: tidak ada perubahan. CORS `*` dipertahankan karena autentikasi memakai bearer token, bukan cookie.

### 8. Password

Advisor menandai **Leaked password protection** nonaktif. Fitur native Supabase itu hanya tersedia pada paket Pro ke atas, sehingga tidak bisa dipakai di paket Free dan tidak bisa diubah lewat SQL.

Tindakan: diganti dengan pemeriksaan di aplikasi (detail di `docs/FASE_15_PASSWORD_POLICY.md`):

- Kebijakan minimum 8 karakter, blocklist kata sandi umum, larangan memakai NIS/nama/email.
- Pemeriksaan **HaveIBeenPwned k-anonymity** di UI dan Edge Function. Hanya 5 karakter pertama hash SHA-1 yang dikirim; kata sandi penuh tidak pernah keluar dari perangkat.
- Bila layanan HIBP tidak dapat dihubungi, password tetap diizinkan (fail-open) agar operasional tidak terhenti.
- Minimum password length di dashboard Supabase tetap disarankan disetel 8 sebagai lapisan server.

Leaked Password Protection native cukup diaktifkan bila sekolah naik ke paket Pro.

### 9. Dependensi

Audit `npm audit --omit=dev` menunjukkan **0 kerentanan** setelah:

- `jspdf` dinaikkan ke `^4.2.1` (memperbaiki Local File Inclusion, PDF injection, dan DoS pada versi sebelumnya). `jspdf-autotable` 5.0.9 mendukung jsPDF v4.
- Paket `xlsx` (0.18.5, prototype pollution + ReDoS, tidak ada perbaikan di registry npm) dihapus.
- Pembacaan file impor memakai `read-excel-file` yang dipelihara.
- Penulisan file berformat tetap memakai `xlsx-js-style`, yang hanya menerima data internal (bukan file unggahan pengguna).

Tindakan: jalankan `npm audit --omit=dev` pada setiap perubahan dependensi dan pastikan hasilnya bersih.

### 10. Security headers dan Content Security Policy

`public/_headers` mengirim:

- `X-Content-Type-Options: nosniff`
- `X-Frame-Options: DENY`
- `Referrer-Policy: strict-origin-when-cross-origin`
- `Permissions-Policy: camera=(self), microphone=(), geolocation=()`
- `Content-Security-Policy`:
  - `default-src 'self'`, `script-src 'self'`, `object-src 'none'`
  - `style-src 'self' 'unsafe-inline'` (diperlukan untuk style inline komponen)
  - `img-src 'self' data: blob:`, `font-src 'self' data:`
  - `connect-src 'self' https://*.supabase.co wss://*.supabase.co https://api.pwnedpasswords.com`
  - `worker-src 'self' blob:`, `media-src 'self' blob:`
  - `base-uri 'self'`, `form-action 'self'`, `frame-ancestors 'none'`
- Cache immutable untuk `/assets/*`.

Verifikasi 13 Desember 2026: E2E produksi 14 langkah lulus (termasuk scanner + fullscreen), ekspor Excel/PDF berhasil (26.802 dan 28.010 byte), scanner kamera + RPC berjalan, semuanya tanpa console error.

Regresi grant: `function_grants_smoke.sql` memastikan `anon` dan `PUBLIC` tidak memiliki `EXECUTE` pada fungsi mana pun, helper `presisi7_private` tidak dapat dieksekusi `authenticated`, dan setiap fungsi `SECURITY DEFINER` mematok `search_path`.

Tindakan: setiap menambah sumber eksternal baru (font, API, WebSocket, worker), perbarui CSP dan uji ulang login, notifikasi realtime, scanner, serta ekspor.

## Pemeriksaan yang disarankan berkala

1. Jalankan Security Advisor dan pastikan tidak ada temuan `ERROR`.
2. Pastikan tidak ada grant tulis baru ke `authenticated` selain lewat RPC.
3. Periksa kembali policy storage bila bucket baru ditambahkan.
4. Pastikan setiap Edge Function baru memverifikasi peran pemanggil.
5. Uji bahwa password umum, memuat NIS/nama, atau yang pernah bocor ditolak.
6. Jalankan `npm audit --omit=dev` dan pastikan tidak ada kerentanan pada dependensi produksi.
7. Pastikan header CSP aktif di produksi dan ekspor Excel/PDF serta scanner tetap berjalan.

## Perubahan file

- `supabase/migrations/0041_security_hardening.sql`
- `public/_headers`
