# Presisi7: Izin setengah hari

Status per 15 Desember 2026.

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

- **Datang terlambat** langsung dicatat sebagai `terlambat` pada tanggal tersebut, termasuk bila siswa belum scan. Bila siswa datang dan scan, waktunya dicatat dan catatan diperbarui. Kehadiran yang sudah tercatat `hadir`/`terlambat` dengan waktu check-in tidak ditimpa.
- **Pulang lebih awal** tidak mengubah status `hadir`/`terlambat`. Catatan keterangan ditambahkan pada baris kehadiran yang ada, atau ditambahkan saat siswa scan bila barisnya belum ada.
- **Sehari penuh** tetap seperti sebelumnya: tanggal yang disetujui dicatat sebagai `izin`/`sakit`, dengan aturan timpa yang sudah ada.

## Batas waktu pengajuan

Menu **Pengaturan → Kebijakan kehadiran** memiliki pengaturan **Batas pengajuan datang terlambat** (default 09:00). Pengajuan `late_arrival` hanya dapat dikirim sampai jam ini pada tanggal yang diajukan. Setelah lewat, pilihan ditutup dan server menolak pengajuan.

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

## Tampilan

- Badge lingkup waktu pada daftar pengajuan admin/wali dan portal siswa.
- Pilihan **Datang terlambat** nonaktif setelah batas jam pengajuan terlewati, dengan keterangan sisa batas pada form.
- Ringkasan lingkup waktu pada dialog review, dengan teks hasil yang berbeda untuk setengah hari.
- Catatan `Izin datang terlambat sampai pukul ...` tampil di laporan harian, ekspor Excel, dan rekap siswa.
- Form responsif: 375 px tanpa overflow (dialog 337 px), tablet 560 px, desktop 560 px.

## Verifikasi

- `supabase/tests/database/request_half_day_smoke.sql` lulus: validasi lintas hari, jam di luar jadwal, setengah hari tanpa jam, penolakan setelah batas pengajuan, konversi `alpa` → `terlambat`, setengah hari tanpa scan tetap `terlambat`, catatan pulang lebih awal, daftar memuat `day_part`/`partial_at`, scan masuk tetap `terlambat`, jendela pulang diperpanjang, dan penolakan pada hari libur.
- `request_verification_smoke.sql`, `fase2_rpc_smoke.sql`, 105 unit test, typecheck, lint, dan build lulus.
- Uji UI Playwright 375 px/768 px/1280 px: dialog tanpa overflow, kolom jam muncul hanya untuk setengah hari, tanpa error console.
- Audit aksesibilitas halaman produksi: tidak ada pelanggaran.
