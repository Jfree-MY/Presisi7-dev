# Presisi7: Pengaturan Sekolah

Status per 14 Desember 2026. Halaman `/pengaturan` menjadi jalur resmi untuk mengubah identitas sekolah dan kebijakan kehadiran tanpa akses database langsung.

## Akses

- Menu **Pengaturan** hanya tampil untuk Admin.
- Role lain yang membuka `/pengaturan` mendapat panel batas akses.
- Penulisan data hanya lewat RPC `rpc_save_school_settings`. Tabel `school_settings` tetap tanpa hak UPDATE langsung untuk browser.
- Nama, jenjang, alamat, logo, dan warna tema dapat dibaca tanpa sesi agar halaman login tetap menampilkan identitas sekolah. Kolom kebijakan lain tetap khusus pengguna terautentikasi.

## Fitur

### Identitas sekolah

- Nama sekolah, 2-120 karakter
- Jenjang: SD, SMP, SMA, SMK, MI, MTs, MA
- Alamat sekolah, maksimal 240 karakter, boleh kosong
- Logo sekolah: PNG, JPG, atau WebP maksimal 5 MB, diunggah ke bucket `school-assets`
- Jika logo belum diunggah, tampil monogram inisial nama sekolah sebagai placeholder
- Nama, jenjang, alamat, dan logo tampil di halaman login, rail navigasi, dan header dashboard
- Nama sekolah juga dipakai pada judul tab browser dan judul laporan
- Unduhan laporan (Excel dan PDF) memakai nama, logo, dan warna tema sekolah yang aktif; logo diletakkan di kiri atas, sedangkan warna tema dipakai untuk garis aksen judul dan kepala tabel

### Warna tema

- Enam pilihan cepat: Teal, Biru, Hijau, Marun, Jingga, Slate
- Input warna khusus dalam format `#RRGGBB`
- Warna langsung dipakai untuk tombol utama, menu aktif, penanda fokus, grafik tren, dan aksen antarmuka
- Teks di atas warna primer dipilih otomatis (putih atau gelap) dan warna teks aksen digelapkan sampai memenuhi kontras WCAG AA, sehingga sekolah tetap dapat memilih warna terang tanpa membuat teks tidak terbaca
- Pratinjau warna tampil sebelum disimpan

### Kebijakan kehadiran

- Formula tingkat kehadiran:
  - Hadir + terlambat dihitung hadir
  - Hanya hadir yang dihitung hadir
- Jam cutoff alpa cadangan
- Wajib scan pulang
- Izinkan siswa mengajukan izin/sakit mandiri
- Keterangan versi kebijakan dan waktu pembaruan terakhir

## Backend

- Migrasi `0050_school_branding.sql` menambahkan kolom `school_address` dan `theme_color`, memperluas constraint jenjang, memberi grant baca kolom branding untuk `anon`, dan membuat `rpc_save_school_settings`.
- Migrasi `0062_request_cutoff_late_status.sql` menambahkan `late_arrival_request_cutoff` (default 09:00) ke Kebijakan kehadiran, beserta validasi di RPC simpan dan RPC pengajuan.
- Migrasi `0065_remove_early_leave_lead.sql` menghapus `early_leave_lead_minutes` sehingga pengajuan pulang lebih awal tidak dibatasi menit sebelum jam pulang.
- Migrasi `0051_branding_anon_id_grant.sql` menambahkan grant kolom `id` agar filter `?id=eq.1` dari PostgREST tidak ditolak.
- RPC lama `rpc_update_school_settings` dipertahankan agar build yang belum diperbarui tetap berjalan; dapat dihapus setelah seluruh klien memakai RPC baru.
- Validasi dilakukan di server: nama, jenjang, alamat, URL logo (`http`/`https`), format warna hex, formula, cutoff, dan boolean kebijakan.
- Setiap perubahan menaikkan `policy_version`, memperbarui `updated_at`, dan mencatat audit `school_settings.update` berisi data lama dan baru, termasuk logo dan warna tema.
- RPC memakai idempotency key agar klik ganda tidak menulis dua perubahan.
- Setelah simpan, cache pengaturan, formula, branding, dashboard, dan tren kehadiran diinvalidasi.

## Verifikasi

- Admin membuka `/pengaturan`: nilai awal tampil sesuai database.
- Simpan perubahan nama sekolah, alamat, logo, dan warna: notifikasi muncul, kebijakan naik versi, dan perubahan langsung terlihat tanpa muat ulang.
- Muat ulang halaman: identitas dan warna tema tetap tersimpan, termasuk saat sesi dipulihkan.
- Ganti tema ke Biru lalu kembali ke Teal: variabel `--primary` berubah dan tetap konsisten setelah muat ulang.
- Audit menampilkan aksi **Pengaturan sekolah diperbarui** dengan kode `school_settings.update`.
- Mobile 375 px, tablet 768 px, laptop 1024 px, dan desktop 1440 px: tanpa overflow horizontal.
- Audit axe-core: 0 pelanggaran pada login, dashboard, laporan, pengaturan, audit, akun, akun saya, scanner, dan tiga dialog.
- Kartu QR siswa dan unduhan laporan mengikuti logo, nama, dan warna tema yang aktif (diuji dengan tema Jingga: garis aksen dan kepala tabel jingga, logo sekolah pada PDF setiap halaman dan pada Excel di sel A1).
- `npm run typecheck`, `npm run lint`, `npm test`, dan `npm run build` lulus.

## Catatan pengujian

Pengujian browser memakai akun Admin sementara. Akun sementara dihapus setelah verifikasi; nilai `school_settings` dikembalikan ke tema awal.
