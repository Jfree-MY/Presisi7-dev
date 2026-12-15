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

- **Datang terlambat** tidak membuat baris kehadiran baru. Bila sudah tercatat `alpa`, status diubah menjadi `izin` dengan catatan jam yang disetujui agar tidak terhitung alpa. Saat siswa benar-benar scan masuk, baris `izin` itu dinaikkan menjadi `hadir`.
- **Pulang lebih awal** tidak mengubah status `hadir`/`terlambat`. Catatan keterangan ditambahkan pada baris kehadiran yang ada, atau ditambahkan saat siswa scan bila barisnya belum ada.
- **Sehari penuh** tetap seperti sebelumnya: tanggal yang disetujui dicatat sebagai `izin`/`sakit`, dengan aturan timpa yang sudah ada.

## Dampak ke scanner

`rpc_scan_qr_attendance` membaca pengajuan setengah hari yang sudah disetujui pada tanggal berjalan:

- `late_arrival` memperpanjang batas scan masuk sampai `partial_at`; status yang dicatat `hadir`, bukan `terlambat`.
- `early_leave` memajukan awal jendela scan pulang ke `partial_at`.
- Metadata event scan memuat `day_part` dan `partial_at`.

## Database

Migration `0061_request_half_day.sql`:

- Enum `request_day_part` (`full_day`, `late_arrival`, `early_leave`).
- Kolom `attendance_requests.day_part` dan `partial_at`.
- Constraint pasangan (`day_part = 'full_day'` jika dan hanya jika `partial_at` kosong) dan satu tanggal untuk setengah hari.
- Index parsial untuk pencarian pengajuan setengah hari yang disetujui.
- Pembaruan `rpc_submit_attendance_request`, `rpc_review_attendance_request`, `rpc_list_attendance_requests`, dan `rpc_scan_qr_attendance`.

## Tampilan

- Badge lingkup waktu pada daftar pengajuan admin/wali dan portal siswa.
- Ringkasan lingkup waktu pada dialog review, dengan teks hasil yang berbeda untuk setengah hari.
- Form responsif: 375 px tanpa overflow (dialog 337 px), tablet 560 px, desktop 560 px.

## Verifikasi

- `supabase/tests/database/request_half_day_smoke.sql` lulus: validasi lintas hari, jam di luar jadwal, setengah hari tanpa jam, konversi `alpa` → `izin`, tambah catatan pulang lebih awal, daftar memuat `day_part`/`partial_at`, scan masuk menaikkan `izin` → `hadir`, jendela pulang diperpanjang, dan penolakan pada hari libur.
- `request_verification_smoke.sql`, `fase2_rpc_smoke.sql`, 105 unit test, typecheck, lint, dan build lulus.
- Uji UI Playwright 375 px/768 px/1280 px: dialog tanpa overflow, kolom jam muncul hanya untuk setengah hari, tanpa error console.
- Audit aksesibilitas halaman produksi: tidak ada pelanggaran.
