# Presisi7 — Keputusan Produk yang Disahkan

Tanggal persetujuan: 7 Desember 2026

Pemilik produk menyetujui seluruh rekomendasi default pada PRD v2.0 §3.

| ID | Keputusan final | Konsekuensi implementasi |
|---|---|---|
| DEC-01 | Satu sesi per siswa per tanggal WIB. | Unique `(student_id, attendance_date)`; check-in dan check-out adalah event dalam satu rekap. |
| DEC-02 | Scan check-in setelah `check_in_end` ditolak. | Server mengembalikan `OUTSIDE_CHECKIN_WINDOW`; cron memproses alpa sesuai cutoff. |
| DEC-03 | Pengajuan izin/sakit retrospektif diperbolehkan. | Pengajuan tetap pending dan memerlukan review; audit menandai konteks retrospektif. |
| DEC-04 | Siswa menggunakan alias internal Supabase Auth berbasis NIS; bukan email yang dapat menerima pesan. | Normalisasi NIS `trim().toLowerCase()`, SHA-256, alias `s-<64 hex>@auth.presisi7.invalid`. Password awal acak per akun; reset/aktivasi melalui admin/alur terverifikasi. |
| DEC-05 | WA/email bukan bagian rilis inti. | Event/outbox dapat disiapkan; integrasi provider tidak masuk fase inti. |
| DEC-06 | Satu Supabase project mewakili satu sekolah. | Tidak ada `school_id` tenant pada rilis inti; isolasi deployment per sekolah. |
| DEC-07 | Alpa otomatis baru dibuat setelah jam pulang kelas, bukan setelah jam masuk. | Cutoff mengikuti `check_out_end` jadwal efektif saat scan pulang diwajibkan; `default_alpa_cutoff_time` hanya fallback. Cron berjalan tiap jam pukul :05 WIB dan melewati kelas yang belum melewati cutoff. Siswa yang sudah check-in tanpa check-out tetap `hadir`/`terlambat`. |

Perubahan terhadap keputusan ini wajib memperbarui PRD, migrasi yang belum production, kontrak API, dan test suite. Migrasi production yang sudah diterapkan tidak diedit; perubahan dilakukan lewat migration baru.
