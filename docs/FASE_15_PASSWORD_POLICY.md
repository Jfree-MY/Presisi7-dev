# Presisi7: Kebijakan dan Pemeriksaan Password

Status per 11 Desember 2026. Pengganti **Leaked Password Protection** native Supabase yang hanya tersedia di paket Pro. Kewajiban mengganti password sementara diatur terpisah di `docs/FASE_16_FORCE_PASSWORD.md`.

## Aturan password

Berlaku untuk pembuatan akun siswa, impor akun, ubah password sendiri, dan ubah password oleh admin:

1. Panjang **8–72 karakter**.
2. Tidak boleh sama dengan kata sandi umum (`password123`, `qwerty`, `12345678`, nama sekolah, dsb).
3. Tidak boleh memuat **NIS** (bila NIS minimal 4 karakter).
4. Tidak boleh memuat **nama** siswa/staf (token nama minimal 4 karakter).
5. Tidak boleh memuat bagian email login (kecuali alias internal siswa `s-...`).
6. Tidak boleh pernah muncul dalam **kebocoran data** menurut HaveIBeenPwned.

Password akun yang dibuat otomatis oleh server (`admin-create-user`, reset password) berasal dari generator acak sehingga tidak perlu diperiksa.

## Pemeriksaan kebocoran (HaveIBeenPwned)

- Hash password memakai **SHA-1** di perangkat atau Edge Function.
- Hanya **5 karakter pertama** hash yang dikirim ke `https://api.pwnedpasswords.com/range/<prefix>` dengan header `Add-Padding: true`.
- Password penuh tidak pernah dikirim ke layanan pihak ketiga.
- Bila HIBP tidak dapat dihubungi dalam 5 detik, password **tetap diizinkan** (fail-open) agar login dan pembuatan akun tidak terhenti saat jaringan bermasalah.

## Titik penerapan

| Titik | Pemeriksaan |
| --- | --- |
| `PasswordChangePanel` (akun saya / portal) | Kebijakan + HIBP sebelum `auth.updateUser` |
| Dialog tambah akun siswa | Kebijakan + HIBP sebelum Edge Function |
| Dialog edit akun siswa | Kebijakan + HIBP sebelum Edge Function |
| Impor akun siswa | Kebijakan per baris + HIBP massal (dedupe, konkurensi 4) |
| Edge Function `admin-create-student-accounts` | Kebijakan + HIBP, tidak bisa dilewati klien |
| Edge Function `admin-update-account` | Kebijakan + HIBP untuk password siswa baru |

## Fail-open dan pesan

- HIBP yang gagal tidak memblokir pengguna; hasil evaluasi menandai `breachCheckUnavailable`.
- Pesan penolakan memakai bahasa Indonesia dan menyebut alasan tanpa membocorkan hash:
  - "Kata sandi terlalu umum. Pilih kombinasi lain."
  - "Kata sandi tidak boleh memakai atau memuat NIS."
  - "Kata sandi ini pernah muncul dalam kebocoran data. Gunakan kata sandi lain."

## Lapisan server

- **Minimum password length = 8** di dashboard Supabase Auth (manual karena bukan objek database). Terverifikasi 13 Desember 2026: permintaan signup dengan password 7 karakter ditolak `422 weak_password` beralasan `length`.
- Bila sekolah naik ke paket Pro, aktifkan **Leaked Password Protection** native sebagai lapisan tambahan.

## Verifikasi

- Unit test `src/lib/password-policy.test.ts`: aturan panjang, blocklist, larangan NIS/nama/email, hash SHA-1, parsing respons HIBP, fail-open.
- `npm run typecheck`, `npm run lint`, `npm test`, `npm run build` harus lulus.
- Uji manual: `password123` ditolak; password kuat dan acak diterima.
