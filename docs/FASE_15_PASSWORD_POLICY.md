# Presisi7: Kebijakan Password

Status per 14 Desember 2026. Kewajiban mengganti password sementara diatur terpisah di `docs/FASE_16_FORCE_PASSWORD.md`.

## Aturan password

Aplikasi hanya memberlakukan batas panjang:

1. Minimal **8 karakter**.
2. Maksimal **72 karakter**.

Atas permintaan pemilik aplikasi (14 Desember 2026), aturan berikut dihapus seluruhnya:

- Larangan kata sandi umum (`password123`, `qwerty`, nama sekolah, dsb).
- Larangan memuat **NIS**.
- Larangan memuat **nama** pengguna.
- Larangan memuat bagian **email login**.
- Pemeriksaan kebocoran data HaveIBeenPwned.

Kata sandi seperti `@dmin123` diterima oleh aplikasi selama panjangnya 8-72 karakter. Tidak ada lagi permintaan jaringan ke `api.pwnedpasswords.com`.

## Titik penerapan

| Titik | Pemeriksaan |
| --- | --- |
| `PasswordChangePanel` (akun saya / portal) | Panjang 8-72 sebelum `auth.updateUser` |
| Dialog tambah akun siswa | Panjang 8-72 |
| Dialog edit akun siswa | Panjang 8-72 |
| Impor akun siswa | Panjang 8-72 per baris |
| Edge Function `admin-create-student-accounts` | Panjang 8-72 per baris |
| Edge Function `admin-update-account` | Panjang 8-72 untuk password baru |

## Kebijakan Supabase Auth

Server Supabase Auth tetap dapat menolak kata sandi di luar kendali aplikasi. Agar `@dmin123` dan kata sandi umum dapat dipakai, atur di Supabase Dashboard > Authentication > Sign In / Providers > Email:

- **Prevent use of leaked passwords**: nonaktif.
- **Password requirements**: pilih hanya huruf kecil, angka, dan simbol (atau tanpa syarat tambahan selain panjang).
- **Minimum password length**: 8.
- Jangan mengaktifkan syarat huruf besar bila kata sandi seperti `@dmin123` harus diterima.

## Verifikasi

- Unit test `src/lib/password-policy.test.ts`: hanya batas panjang yang diuji; `@dmin123`, kata sandi umum, dan kata sandi yang memuat NIS/nama/email diterima.
- `npm run typecheck`, `npm run lint`, `npm test`, `npm run build` harus lulus.
