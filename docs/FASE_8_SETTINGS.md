# Presisi7: Pengaturan Sekolah

Status per 11 Desember 2026. Halaman `/pengaturan` menjadi jalur resmi untuk mengubah identitas sekolah dan kebijakan kehadiran tanpa akses database langsung.

## Akses

- Menu **Pengaturan** hanya tampil untuk Admin.
- Role lain yang membuka `/pengaturan` mendapat panel batas akses.
- Penulisan data hanya lewat RPC `rpc_update_school_settings`. Tabel `school_settings` tetap tanpa hak UPDATE langsung untuk browser.

## Fitur

### Identitas sekolah

- Nama sekolah, 2-120 karakter
- Jenjang: SD, SMP, SMA, SMK, MI, MTs, MA
- Nama dan jenjang dipakai pada judul laporan dan tampilan aplikasi

### Kebijakan kehadiran

- Formula tingkat kehadiran:
  - Hadir + terlambat dihitung hadir
  - Hanya hadir yang dihitung hadir
- Jam cutoff alpa otomatis
- Wajib scan pulang
- Izinkan siswa mengajukan izin/sakit mandiri
- Keterangan versi kebijakan dan waktu pembaruan terakhir

## Backend

- Migrasi `0038_school_settings.sql` menambahkan `rpc_update_school_settings`.
- Validasi dilakukan di server: nama, jenjang, formula, cutoff, dan boolean kebijakan.
- Setiap perubahan menaikkan `policy_version`, memperbarui `updated_at`, dan mencatat audit `school_settings.update` berisi data lama dan baru.
- RPC memakai idempotency key agar klik ganda tidak menulis dua perubahan.
- Setelah simpan, cache pengaturan, formula, dashboard, dan tren kehadiran diinvalidasi.

## Verifikasi

- Admin membuka `/pengaturan`: nilai awal tampil sesuai database.
- Simpan perubahan nama sekolah dan cutoff: notifikasi muncul, kebijakan naik dari versi 1 ke versi 2.
- Muat ulang halaman: nilai baru tetap tersimpan.
- Audit menampilkan aksi **Pengaturan sekolah diperbarui** dengan kode `school_settings.update`.
- Nilai dikembalikan ke kondisi awal setelah pengujian.
- Mobile 390 px: tanpa overflow.
- 0 console error.
- `npm run typecheck`, `npm run lint`, `npm test`, dan `npm run build` lulus.

## Catatan pengujian

Pengujian browser memakai akun Admin sementara karena kata sandi Admin utama sudah diubah oleh pemilik akun. Akun sementara, audit, idempotency, dan perubahan kebijakan uji dihapus setelah verifikasi. Nilai `school_settings` dan `policy_version` dikembalikan ke kondisi awal.
