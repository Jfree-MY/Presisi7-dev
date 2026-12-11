# Presisi7: Wajib Ganti Password Sementara

Status per 11 Desember 2026. Akun yang dibuat atau direset admin memakai password sementara. Pengguna wajib menggantinya sebelum memakai aplikasi.

## Alur

1. Admin membuat akun master/siswa atau mereset password. Edge Function menandai `profiles.must_change_password = true`.
2. Pengguna login dengan password sementara.
3. `AppShell` membaca flag dari profil. Bila `true`, semua halaman dialihkan ke `/ganti-password`.
4. Pengguna mengganti password. Setelah `auth.updateUser` berhasil, aplikasi memanggil RPC `rpc_mark_password_changed` untuk membersihkan flag.
5. Aplikasi memuat ulang profil dan mengarahkan pengguna ke dashboard/portal.

## Titik yang menandai password sementara

| Proses | Perilaku |
| --- | --- |
| `admin-create-user` | Akun staf baru mendapat flag `true` |
| `admin-create-student-accounts` | Akun siswa baru mendapat flag `true` |
| `admin-account-actions` (`reset_password`) | Password acak baru + flag `true` |
| `admin-update-account` | Password siswa yang diubah admin + flag `true` |
| `rpc_bootstrap_admin` | Admin pertama tidak dipaksa (password ditentukan pemilik) |

## Database

Migrasi `0042_force_password_change.sql`:

- Kolom `profiles.must_change_password boolean not null default false`.
- Grant `SELECT (must_change_password)` kepada `authenticated` agar aplikasi dapat membaca flag miliknya sendiri.
- RPC `rpc_mark_password_changed()` (`SECURITY DEFINER`, hanya `authenticated`) yang membersihkan flag untuk `auth.uid()`. Update langsung ke tabel tetap ditolak.

## UI

- Route baru `/ganti-password` dengan `ForcePasswordPage`.
- `PasswordChangePanel` menerima prop `forced` dan `onChanged`.
- Bila flag aktif, navigasi lain tidak dapat dibuka sampai password diganti.

## Verifikasi

- Smoke test `supabase/tests/database/password_change_smoke.sql`:
  - flag awal `true`,
  - update langsung ditolak,
  - RPC membersihkan flag dan idempoten,
  - `anon` tidak dapat mengeksekusi RPC.
- Uji browser: login akun hasil `admin-create-user` diarahkan ke `/ganti-password`, setelah ganti password diarahkan ke dashboard, dan flag di database menjadi `false`.
- Uji Edge Function `admin-account-actions` reset password: flag kembali `true`.
