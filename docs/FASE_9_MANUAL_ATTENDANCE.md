# Presisi7: Input dan Koreksi Kehadiran Manual

Status per 11 Desember 2026. Koreksi kehadiran dilakukan dari **Laporan > Harian** tanpa membuka akses database langsung.

## Akses

- Admin dan Staff TU dapat membuat catatan manual serta mengoreksi status, jam masuk, dan jam pulang untuk tanggal mana pun.
- Petugas piket hanya dapat bekerja pada tanggal hari ini. Petugas piket dapat membuat catatan hadir/terlambat/bolos atau mengubah hadir/terlambat menjadi bolos.
- Wali kelas dan kepala sekolah hanya membaca laporan; tombol aksi tidak ditampilkan.
- Tombol **Input** muncul pada siswa yang belum dicatat. Tombol **Koreksi** muncul pada siswa yang sudah memiliki catatan.

## Alur

1. Buka **Laporan**, tab **Harian**, pilih tanggal dan kelas.
2. Klik **Input** atau **Koreksi** pada baris siswa.
3. Pilih status baru. Untuk hadir/terlambat, isi waktu masuk (boleh kosong untuk hari ini) dan waktu pulang bila ada.
4. Isi alasan minimal 5 karakter. Alasan tersimpan di audit.
5. Simpan. Baris laporan langsung diperbarui dan notifikasi hasil tampil di atas tabel.

## Backend

- Memakai RPC `rpc_manual_or_correct_attendance` yang sudah ada.
- Validasi peran, tanggal, status, jam, dan alasan dilakukan di server.
- Setiap perubahan menulis `attendance_events` dan audit `attendance.manual_entry` atau `attendance.correction` secara atomik.
- Tanggal lampau wajib memiliki waktu masuk untuk status hadir/terlambat.
- Status izin, sakit, dan alpa tidak menyimpan jam masuk/pulang.
- Idempotency key mencegah penyimpanan ganda saat tombol diklik berulang.
- Setelah simpan, cache harian, bulanan, rentang, rekap, dashboard, portal, dan audit diinvalidasi.

## Verifikasi

- Admin membuat catatan manual baru pada tanggal lampau: status tersimpan dan tampil di laporan.
- Admin mengoreksi catatan tersebut menjadi hadir dengan jam masuk 07:15 dan jam pulang 14:00: nilai berubah di tabel.
- Audit menampilkan **Absensi manual** dan **Koreksi absensi** dengan alasan pengujian.
- Petugas piket pada tanggal selain hari ini melihat tombol nonaktif.
- Mobile 390 px: tabel tetap dapat digulir, tanpa overflow halaman.
- 0 console error.
- `npm run test:e2e` lulus untuk login Admin, dashboard, kelas, akun siswa, jadwal, laporan, pengaturan, audit, dan navigasi mobile.
- Data, audit, idempotency, dan akun uji dibersihkan setelah verifikasi.
