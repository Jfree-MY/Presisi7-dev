# Presisi7: Hapus kelas, backup, dan reset data

Status per 14 Desember 2026. Dokumen ini menjelaskan dua perubahan: hapus kelas yang kini ikut membersihkan data turunannya, dan halaman **Backup & reset** untuk mengunduh, memulihkan, atau mengosongkan data dari dalam aplikasi.

## Hapus kelas

Sebelumnya `rpc_delete_class` hanya menghapus baris `classes`. Jika kelas sudah dipakai, foreign key menolak dan admin melihat pesan "Kelas masih dipakai siswa, jadwal, atau riwayat kehadiran".

Sekarang penghapusan berjalan dalam satu transaksi dan membersihkan data turunan milik kelas:

1. `attendance_events` (riwayat scan) untuk catatan kehadiran kelas tersebut
2. `attendance` (catatan kehadiran kelas)
3. `school_calendar` yang menunjuk jadwal kelas
4. `schedules` kelas
5. `student_enrollments` kelas
6. `classes`

Data siswa **tidak dihapus**. Siswa hanya kehilangan pendaftaran pada kelas tersebut dan tampil tanpa kelas sampai didaftarkan ulang.

Sebelum menghapus, dialog menampilkan dampak nyata lewat `rpc_class_delete_impact`: jumlah siswa terdaftar, jadwal, catatan kehadiran, riwayat scan, dan entri kalender khusus. Alasan wajib diisi minimal 5 karakter, dan aksi tercatat sebagai `class.delete` beserta jumlah data yang ikut terhapus.

Kedua RPC hanya dapat dipanggil `admin` dan `petugas_tu`.

## Halaman Backup & reset

Rute: `/backup`, menu **Laporan & sistem > Backup & reset**, hanya untuk role `admin`.

### Unduh backup

Tombol **Unduh backup (.zip)** memanggil `rpc_create_backup`, lalu menyusun ZIP di browser:

- `manifest.json`: ringkasan versi, waktu, sekolah, jumlah baris, dan daftar tabel
- `data.json`: snapshot lengkap

Isi backup:

- tahun ajaran, kelas, siswa, pendaftaran siswa
- jadwal, kalender sekolah
- pengajuan izin/sakit, catatan kehadiran, riwayat scan
- token QR (hash token, sehingga kartu yang sudah dicetak tetap berlaku setelah pemulihan)
- pengaturan sekolah (nama, jenjang, alamat, logo, warna tema, kebijakan kehadiran)
- akun login: email, hash kata sandi bcrypt, status konfirmasi, serta profil (nama, peran, status aktif, wajib ganti kata sandi)

Tidak ikut dibackup:

- perangkat scanner karena menyimpan hash rahasia perangkat
- notifikasi (sementara)
- riwayat audit (append-only)
- berkas di Storage (`school-assets`, `leave-attachments`)

### Pulihkan dari backup

1. Pilih berkas `.zip` (maksimal 30 MB).
2. Aplikasi membaca `data.json`, memvalidasi skema dan versi, lalu menampilkan pratinjau jumlah siswa, kelas, kehadiran, jadwal, pengajuan, dan token QR.
3. Isi alasan, ketik `PULIHKAN DATA`, lalu konfirmasi.

Server (`rpc_restore_backup`) mengganti seluruh data operasional dalam satu transaksi:

- Data lama dikosongkan lebih dulu.
- Akun dipulihkan lebih dulu: akun yang sudah tidak ada dibuat ulang di `auth.users` dan `auth.identities` dengan hash kata sandi dari backup, sehingga kata sandi lama tetap berlaku. Profil (nama, peran, status aktif) diselaraskan.
- Akun yang masih ada tidak diubah kata sandinya; hanya profilnya yang diselaraskan.
- Akun dengan email yang sudah dipakai akun lain dilewati dan jumlahnya dilaporkan.
- Akun admin yang sedang memulihkan selalu dipertahankan sebagai admin aktif agar tidak terkunci.
- Baris data dimasukkan ulang sesuai urutan foreign key, sehingga siswa kembali terhubung ke akun dan kelas ke wali kelasnya.
- Perangkat yang sudah terpasang dan riwayat audit dipertahankan.
- Referensi ke akun yang tidak ada (misalnya wali kelas yang tidak ikut backup) dinetralkan menjadi kosong.
- Referensi perangkat pada riwayat scan dinetralkan bila perangkat tidak ada.
- Pengajuan yang sudah diputuskan tetapi akun peninjau tidak tersedia dikembalikan ke status `pending` agar konsisten dengan constraint. Jumlahnya dilaporkan pada pesan sukses.
- Pengaturan sekolah diganti dengan isi backup, dan `policy_version` dinaikkan.
- Aksi tercatat sebagai `data.restore`.

Backup yang dibuat sebelum versi ini tidak memuat akun. Jika akun sudah terhapus oleh reset, backup lama hanya dapat memulihkan data, bukan login. Karena itu unduh backup baru sebelum menjalankan reset.

Jika terjadi kesalahan, transaksi dibatalkan dan data lama tidak berubah.

### Reset data aplikasi

Isi alasan, ketik `HAPUS SEMUA DATA`, lalu konfirmasi. `rpc_reset_app_data`:

- Menghapus seluruh data operasional: tahun ajaran, kelas, siswa, pendaftaran, jadwal, kalender, pengajuan, kehadiran, riwayat scan, token QR, notifikasi, perangkat, dan audit.
- Menghapus akun non-admin beserta baris `auth.users`-nya.
- Mempertahankan akun ber-role `admin` dan baris `school_settings` (identitas, logo, warna tema, kebijakan kehadiran).
- Menulis satu entri audit `data.reset` berisi jumlah data yang dihapus.

Setelah reset, sekolah dapat memulihkan backup atau mulai mengisi data baru.

## Catatan keamanan dan batasan

- Project Supabase memuat library `safeupdate` pada role `authenticator`, jadi setiap `DELETE`/`UPDATE` di fungsi database wajib punya klausa `WHERE` (dipakai `where true` untuk mengosongkan tabel). Tanpa itu, aplikasi menerima pesan `DELETE requires a WHERE clause`.

- Semua RPC memeriksa `auth.uid()` dan hanya menerima role `admin` (kecuali hapus kelas yang juga menerima `petugas_tu`).
- RPC backup, restore, dan reset dicabut dari `anon` dan `PUBLIC`.
- Berkas backup memuat data pribadi siswa dan hash kata sandi bcrypt semua akun. Siapa pun yang memegang berkas dapat mencoba memecahkan hash, jadi simpan sebagai data rahasia dan jangan unggah ke tempat publik.
- Hash kata sandi hanya disalin ke `auth.users` saat akun belum ada. Akun yang masih ada tidak diubah kata sandinya.
- Logo tidak disertakan sebagai berkas. Backup menyimpan URL logo. Pada project yang sama, objek Storage tetap tersedia setelah reset karena reset tidak menghapus bucket. Untuk memindahkan data ke project lain, unggah logo dan berkas lampiran secara terpisah.
- Pemulihan mengirim satu payload JSON. Untuk data yang sangat besar (ratusan ribu baris kehadiran), gunakan prosedur `pg_dump`/`pg_restore` di `docs/BACKUP_RESTORE.md`.

## Memulihkan akun dari dump database

Jika akun sudah terhapus oleh reset sebelum fitur akun ada, ZIP lama tidak memuat akun. Selama masih ada dump `pg_dump`, akun dapat dipulihkan:

1. Ekstrak data dengan `pg_restore --data-only --schema=auth --table=users --table=identities --schema=public --table=profiles --table=students --table=classes`.
2. Masukkan `auth.users` (termasuk `encrypted_password`), `auth.identities`, dan `public.profiles` dengan `on conflict do nothing`, lalu set `presisi7.suppress_notify` agar tidak membuat notifikasi sambutan.
3. Hubungkan kembali `students.user_id` berdasarkan id siswa dan `classes.homeroom_teacher_id` berdasarkan nama kelas + tahun ajaran (id kelas bisa berubah jika kelas sempat dibuat ulang).
4. Catat tindakan sebagai `data.recover_accounts` di audit.

Kata sandi yang berlaku adalah kata sandi pada saat dump dibuat.

## Verifikasi

- `supabase/tests/database/backup_restore_reset_smoke.sql`: backup akun, larangan akses TU, restore, penolakan frasa reset yang salah, reset (data terhapus, admin tetap, akun non-admin hilang), lalu restore setelah reset. Diuji bahwa akun siswa dan TU dibuat ulang dengan hash kata sandi yang sama, identity email dibuat, siswa terhubung kembali ke akunnya, dan wali kelas terhubung lagi. Semua di dalam transaksi dan `rollback`.
- `supabase/tests/database/staff_delete_import_smoke.sql` diperbarui: hapus kelas berisi siswa sekarang berhasil, siswa tetap ada.
- `supabase/tests/database/function_grants_smoke.sql` lulus untuk RPC baru.
- `src/features/backup/format.test.ts`: validasi skema/versi, roundtrip ZIP, hitung otomatis, dan nama berkas.
- Browser: unduh ZIP nyata, validasi isi (`manifest.json` + `data.json`), pilih berkas untuk pratinjau, buka dialog pulihkan dan reset (validasi frasa), buka dialog hapus kelas dengan dampak nyata, uji 375 px tanpa overflow, axe-core 0 pelanggaran pada halaman dan kedua dialog.
