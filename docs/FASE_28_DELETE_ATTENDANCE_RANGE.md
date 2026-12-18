# Fase 28 — Hapus Data Kehadiran per Rentang Tanggal

Status per 18 Desember 2026.

## Ringkasan

Admin dapat menghapus catatan kehadiran beserta riwayat scan (`attendance_events`) pada rentang tanggal tertentu langsung dari tab **Rentang tanggal** di halaman Laporan. Penghapusan bersifat permanen dan tercatat di audit.

## Yang dihapus

- Baris `attendance` dengan `attendance_date` di antara tanggal mulai dan selesai. Bila filter kelas diisi, hanya baris dengan `class_id` kelas tersebut; tanpa filter kelas berlaku untuk semua kelas.
- Baris `attendance_events` yang menunjuk catatan kehadiran tersebut.

## Yang tidak dihapus

- Siswa, kelas, pendaftaran, jadwal, kalender, dan tahun ajaran.
- Pengajuan izin/sakit (`attendance_requests`) beserta lampirannya.
- Akun, perangkat, notifikasi, pengaturan sekolah, dan audit.
- Catatan kehadiran di luar rentang tanggal.

## Alur UI

1. Buka **Laporan → Rentang tanggal**, atur tanggal mulai dan selesai.
2. Panel **Hapus data kehadiran** hanya tampil untuk role Admin. Penghapusan mengikuti filter kelas: pilih satu kelas untuk menghapus kelas itu saja, atau biarkan **Semua kelas** untuk seluruh kelas. Pencarian hanya memengaruhi tampilan serta unduhan.
3. Dialog menampilkan dampak dari server: jumlah catatan kehadiran, riwayat scan, siswa terdampak, kelas terdampak, dan rincian per status.
4. Admin mengisi alasan (5–300 karakter) dan mengetik `HAPUS DATA KEHADIRAN`.
5. Tombol konfirmasi nonaktif bila tidak ada catatan pada rentang tersebut.

## Kontrak RPC

- `rpc_attendance_delete_impact(p_start_date, p_end_date, p_class_id)` — khusus Admin; mengembalikan jumlah `attendance`, `attendance_events`, `students`, `classes`, dan `by_status` untuk semua kelas atau kelas terpilih.
- `rpc_delete_attendance_range(p_start_date, p_end_date, p_reason, p_confirmation, p_idempotency_key, p_class_id)` — khusus Admin; menghapus dalam satu transaksi (opsional dibatasi `p_class_id`), mendukung idempotensi, dan menulis audit `attendance.delete_range`.

Semua `DELETE` memakai klausa `WHERE` dan berjalan dengan izin internal `presisi7.allow_purge` agar trigger append-only `attendance_events` mengizinkan penghapusan yang sah.

## Verifikasi

- Migrasi: `supabase/migrations/0070_delete_attendance_range.sql` dan `supabase/migrations/0072_delete_range_filters.sql` (filter kelas).
- Smoke test: `supabase/tests/database/delete_attendance_range_smoke.sql` dan `delete_range_filters_smoke.sql` (dampak, validasi, hak akses, filter kelas, penghapusan catatan + event, data di luar rentang/filter, audit, idempotensi; diakhiri rollback).
- Unit test: `src/features/reports/delete-range.test.ts`.
- Gerbang lulus: typecheck, lint, 112 unit test, build, `npm audit --omit=dev` (0 kerentanan).
