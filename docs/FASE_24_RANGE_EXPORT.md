# Presisi7: Ekspor laporan rentang tanggal

Status per 14 Desember 2026.

## Fitur

Tab **Laporan > Rentang tanggal** sekarang memiliki tombol:

- **Ekspor .xlsx**
- **Ekspor PDF**

Unduhan mengikuti filter yang aktif: tanggal mulai/selesai, kelas, dan pencarian siswa. Yang diunduh adalah **seluruh siswa pada filter tersebut**, bukan hanya halaman yang sedang tampil.

## Isi Excel

Satu sheet `Rentang`:

- Judul laporan, nama sekolah, logo sekolah, dan warna tema.
- Meta: rentang tanggal, kelas, jumlah siswa, formula kehadiran, dan kata kunci pencarian bila ada.
- Header: No, NIS, Nama, Kelas, Hadir, Terlambat, Izin, Sakit, Alpa, Bolos, Total, Kehadiran.
- Keterangan status di bagian bawah.
- Blok tanda tangan: tabel tanpa garis/warna dengan Wakil Kepala Bidang Kesiswaan (kiri atas), tempat/tanggal dan Staf TU/Petugas Kesiswaan (kanan atas), serta Mengetahui / Kepala Sekolah (tengah bawah) — diatur di Pengaturan.
- Logo disematkan ke dalam file, bukan tautan.

## Isi PDF

A4 landscape dengan header sekolah, logo, dan garis aksen tema:

1. Ringkasan total catatan dan tingkat kehadiran.
2. Tabel rekap per kelas: status, total, dan persentase kehadiran.
3. Tabel rekap per siswa: NIS, nama, kelas, seluruh status, total, dan persentase.
4. Blok tanda tangan di halaman terakhir (halaman baru bila ruang tidak cukup).
5. Footer nama sekolah dan nomor halaman.

Kepala tabel memakai warna tema sekolah dengan teks yang otomatis kontras.

## Pengambilan data

`fetchAllRangeRecap` memanggil `rpc_attendance_student_recap` per 200 baris sampai seluruh hasil filter terambil, dengan batas aman 5000 siswa. Ringkasan kelas memakai `rpc_school_attendance_summary` yang sudah dimuat halaman.

## Verifikasi

- Ekspor nyata pada rentang 1-14 Desember 2026: Excel berisi logo sekolah (52 KB), nama sekolah, meta, header status, dan baris siswa; PDF 1 halaman berisi logo, ringkasan kelas, dan rekap siswa.
- Tombol mengikuti status filter, menampilkan pesan berhasil/gagal, dan nonaktif saat data kosong.
- 375 px tanpa overflow; tombol ekspor turun menjadi satu baris penuh.
- Typecheck, lint, 105 unit test, dan build lulus.
