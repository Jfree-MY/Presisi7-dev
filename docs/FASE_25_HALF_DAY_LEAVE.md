# Presisi7: Izin setengah hari

Status per 18 Desember 2026.

## Fitur

Form **Ajukan izin/sakit** kini memiliki pilihan **Lingkup waktu**:

- **Sehari penuh** — perilaku lama, tanpa jam.
- **Datang terlambat** — siswa diizinkan masuk sampai jam tertentu.
- **Pulang lebih awal** — siswa diizinkan pulang mulai jam tertentu.

Izin setengah hari hanya berlaku untuk **satu tanggal**. Jam wajib diisi dan divalidasi terhadap jadwal kelas yang efektif pada tanggal tersebut:

- Jam datang harus setelah jam masuk berakhir dan sebelum jam pulang dimulai.
- Jam pulang harus antara jam masuk dan sebelum jam pulang berakhir.
- Tanggal harus hari belajar dan siswa harus punya kelas serta jadwal.

## Alur persetujuan

Tidak ada perubahan pada alur verifikasi: wali kelas memverifikasi, TU/Admin memutuskan.

Saat disetujui:

- **Datang terlambat** dicatat sebagai `terlambat` dengan keterangan `izin datang terlambat sampai pukul HH.MM` (format titik) pada tanggal tersebut, termasuk bila siswa belum scan. Bila siswa datang dan scan sampai `partial_at`, waktunya dicatat, status tetap `terlambat`, dan keterangan check-in ditambahkan. Kehadiran yang sudah tercatat `hadir`/`terlambat` dengan waktu check-in tidak ditimpa. Bila siswa tidak scan masuk sampai `partial_at`, job alpa mengubah status menjadi `alpa`; bila sudah scan masuk tetapi tidak scan pulang sampai `check_out_end`, status menjadi `bolos` saat scan pulang diwajibkan.
- Selama pengajuan `late_arrival` sudah diverifikasi wali kelas tetapi belum disetujui TU/Admin, laporan harian menampilkan status `Belum dicatat` dengan keterangan `Pengajuan izin datang terlambat belum disetujui oleh TU`; job alpa tidak menandai siswa `alpa` selama pengajuan masih `pending`.
- **Pulang lebih awal** tidak mengubah status `hadir`/`terlambat`. Catatan keterangan ditambahkan pada baris kehadiran yang ada, atau ditambahkan saat siswa scan bila barisnya belum ada.
- **Sehari penuh** tetap seperti sebelumnya: tanggal yang disetujui dicatat sebagai `izin`/`sakit`, dengan aturan timpa yang sudah ada.

## Batas waktu pengajuan

Menu **Pengaturan → Kebijakan kehadiran** memiliki pengaturan **Batas pengajuan datang terlambat** (default 09:00). Pengajuan `late_arrival` hanya dapat dikirim sampai jam ini pada tanggal yang diajukan. Setelah lewat, form menampilkan peringatan `batas waktu pengajuan izin datang terlambat maksimal pukul 09.00` (mengikuti jam cutoff) dan server menolak pengajuan dengan pesan yang sama.

Pengajuan `early_leave` tidak memiliki batas menit sebelum jam pulang dan tetap dapat dikirim selama jam pulang yang diminta masih valid terhadap jadwal kelas.

## Dampak ke scanner

`rpc_scan_qr_attendance` membaca pengajuan setengah hari yang sudah disetujui pada tanggal berjalan:

- `late_arrival` memperpanjang batas scan masuk sampai `partial_at` dan mencatat status `terlambat`, bukan `hadir`.
- `early_leave` memajukan awal jendela scan pulang ke `partial_at`.
- Check-out tetap membutuhkan check-in, termasuk untuk baris `terlambat` yang belum sempat scan.
- Metadata event scan memuat `day_part` dan `partial_at`.

## Database

Migration `0061_request_half_day.sql`:

- Enum `request_day_part` (`full_day`, `late_arrival`, `early_leave`).
- Kolom `attendance_requests.day_part` dan `partial_at`.
- Constraint pasangan (`day_part = 'full_day'` jika dan hanya jika `partial_at` kosong) dan satu tanggal untuk setengah hari.
- Index parsial untuk pencarian pengajuan setengah hari yang disetujui.
- Pembaruan `rpc_submit_attendance_request`, `rpc_review_attendance_request`, `rpc_list_attendance_requests`, dan `rpc_scan_qr_attendance`.

Migration `0062_request_cutoff_late_status.sql` menambah kolom `late_arrival_request_cutoff` dan `early_leave_lead_minutes`, validasi batas pada RPC submit, status `terlambat` pada persetujuan dan scan, serta notifikasi yang menyebut lingkup setengah hari.

Migration `0063_late_arrival_without_scan.sql` melonggarkan constraint `attendance_status_time_consistency` agar `terlambat` boleh tanpa waktu check-in, memperbaiki persetujuan agar tidak menimpa check-in yang sudah ada, dan mewajibkan check-in sebelum check-out.

Migration `0064_request_notification_scope.sql` mengembalikan penerima `kepala_sekolah` pada notifikasi pengajuan.

Migration `0065_remove_early_leave_lead.sql` menghapus `early_leave_lead_minutes` beserta validasinya, sehingga pengajuan pulang lebih awal kembali fleksibel. Batas pengajuan datang terlambat tetap berlaku.

Migration `0069_late_arrival_report_status.sql` menyatukan perilaku terbaru: pesan batas pengajuan memakai format jam titik (`09.00`), laporan harian menampilkan `Belum dicatat` dengan keterangan pengajuan terverifikasi yang belum disetujui TU, persetujuan mencatat `Terlambat` dengan keterangan `izin datang terlambat sampai pukul HH.MM`, scan mencatat check-in dalam batas izin, dan job alpa memakai `partial_at` izin datang terlambat sebagai cutoff serta mengubah siswa tanpa check-in menjadi `alpa` lalu `bolos` bila tidak check-out.

## Tampilan

- Badge lingkup waktu pada daftar pengajuan admin/wali dan portal siswa.
- Pilihan **Datang terlambat** tetap dapat dipilih setelah batas jam terlewati; form menampilkan peringatan `batas waktu pengajuan izin datang terlambat maksimal pukul HH.MM` dan menolak pengiriman. Sebelum batas, form menjelaskan konsekuensi alpa/terlambat/bolos.
- Daftar pengajuan dan portal siswa menampilkan keterangan laporan `belum dicatat` untuk pengajuan datang terlambat yang sudah diverifikasi tetapi belum disetujui TU.
- Ringkasan lingkup waktu pada dialog review, dengan teks hasil yang berbeda untuk setengah hari.
- Catatan `izin datang terlambat sampai pukul HH.MM` tampil di laporan harian, ekspor Excel/PDF, dan keterangan pengajuan.
- Form responsif: 375 px tanpa overflow (dialog 337 px), tablet 560 px, desktop 560 px.

## Verifikasi

- `supabase/tests/database/request_half_day_smoke.sql` lulus: validasi lintas hari, jam di luar jadwal, setengah hari tanpa jam, penolakan setelah batas pengajuan dengan pesan baru, laporan `Belum dicatat` sebelum persetujuan TU, konversi `alpa` → `terlambat`, setengah hari tanpa scan tetap `terlambat`, catatan pulang lebih awal, daftar memuat `day_part`/`partial_at`, scan masuk tetap `terlambat`, jendela pulang diperpanjang, dan penolakan pada hari libur.
- `supabase/tests/database/late_arrival_lifecycle_smoke.sql` lulus: batas `partial_at` per izin, tanpa scan menjadi `alpa` dengan event `auto_alpa`, scan dalam batas tetap `terlambat`, check-in tanpa check-out menjadi `bolos` dengan event `auto_bolos`, notifikasi wali kelas, dan laporan harian.
- `late-arrival.test.ts` lulus untuk format jam titik dan pesan batas pengajuan.
- Typecheck, lint, 108 unit test, dan build lulus.
