# Presisi7: Perbaikan Pengajuan dan Login

Status per 10 Desember 2026. Perbaikan ini mencakup pembersihan data pengajuan lama, aturan persetujuan yang dapat menimpa kehadiran hadir, filter riwayat untuk Admin, dan isolasi sesi antar akun.

## Pembersihan data pengajuan

- Seluruh baris `attendance_requests`, idempotency key pengajuan, dan audit `attendance_request.*` dihapus sebelum perubahan diterapkan.
- Tabel pengajuan kembali kosong dan siap dipakai dengan aturan baru.
- Tidak ada lampiran pengajuan yang tersisa.

## Persetujuan menimpa kehadiran hadir

- Siswa yang sudah tercatat `hadir` atau `terlambat` dapat diubah menjadi `izin` atau `sakit` ketika pengajuannya disetujui.
- Syaratnya:
  - status kehadiran saat ini `hadir` atau `terlambat`,
  - pengajuan dibuat pada tanggal yang sama,
  - waktu pengajuan berada di antara jam masuk dan jam pulang sesuai jadwal kelas atau jadwal default sekolah.
- Saat ditimpa, jam masuk dan jam pulang dikosongkan, lalu `attendance_request_id` dihubungkan ke pengajuan.
- Jika pengajuan dibuat di luar jam sekolah, kehadiran tidak diubah dan tanggal dicatat sebagai `skipped_dates` dengan alasan yang jelas.
- Status `bolos`, `izin`, dan `sakit` yang sudah ada tetap tidak ditimpa.
- Event `request_approved` menyimpan `replaced_status` agar jejak perubahan dapat diaudit.

## Filter riwayat pengajuan untuk Admin

- Filter kelas, tanggal mulai, dan tanggal selesai hanya tampil untuk role Admin.
- Filter tanggal memakai irisan tanggal pengajuan dan maksimal 366 hari.
- Kedua tanggal harus diisi bersamaan; filter tidak valid menampilkan peringatan tanpa memanggil RPC.
- Tombol **Reset filter** mengembalikan daftar ke seluruh pengajuan pada tab status aktif.
- `rpc_list_attendance_requests` sekarang menerima `p_class_id`, `p_start_date`, dan `p_end_date`. Overload lima argumen lama dihapus agar PostgREST tidak mengembalikan status 300.
- Kelas pada baris pengajuan dihitung dari enrollment efektif pada tanggal mulai pengajuan.

## Login dan isolasi akun

- Login Admin diarahkan langsung ke `/dashboard`.
- Login siswa diarahkan langsung ke `/portal`.
- Cache React Query dibersihkan setiap kali `user.id` berubah, sehingga pergantian akun Admin ke siswa atau sebaliknya tidak menyisakan menu, role, atau data dashboard akun sebelumnya.
- Token refresh untuk pengguna yang sama tidak menghapus cache.

## Verifikasi

- Uji RPC persetujuan:
  - Siswa dengan `hadir` dan pengajuan dibuat pukul 15:30 pada jam sekolah 15:00-17:00: `applied_count = 1`, status berubah menjadi `izin`, jam masuk/pulang menjadi kosong.
  - Siswa dengan `terlambat` dan pengajuan dibuat pada jam sekolah: status berubah menjadi `izin` dan tampil di dashboard serta laporan.
  - Siswa dengan `hadir` dan pengajuan dibuat pukul 20:00: `applied_count = 0`, status tetap `hadir`, alasan skip tampil.
- Koreksi data: pengajuan NIS 2425006 yang sebelumnya disetujui tetapi kehadiran `terlambat` tidak berubah sudah direview ulang dengan aturan baru. Kehadiran berubah menjadi `izin`, jam masuk/pulang dikosongkan, dan ringkasan hari itu menjadi hadir 5, terlambat 1, izin 1.
- Setelah persetujuan, cache dashboard, tren, laporan harian/bulanan, rekap, dan portal siswa otomatis diinvalidasi.
- Uji browser filter Admin:
  - Tanpa filter: 3 pengajuan.
  - Filter kelas X: 2 pengajuan.
  - Filter kelas X dan tanggal 11-12 Desember: 1 pengajuan.
  - Reset filter: kembali 3 pengajuan.
  - Filter tanggal 11-12 Desember tanpa kelas: 2 pengajuan.
- Uji browser pergantian akun:
  - Admin ke dashboard dengan 12 menu.
  - Admin keluar, siswa masuk ke portal dengan 2 menu tanpa teks dashboard admin.
  - Siswa keluar, Admin masuk kembali ke dashboard dengan menu lengkap dan data benar.
- 0 console error.
- `npm run typecheck`, `npm run lint`, `npm test` (22 test), dan `npm run build` lulus.
- Data uji pengajuan, idempotency, event, dan audit sudah dibersihkan.
