# Fase 29 — Hapus Riwayat Pengajuan Izin/Sakit per Rentang Tanggal

Status per 18 Desember 2026.

## Ringkasan

Admin dapat menghapus riwayat pengajuan izin/sakit berdasarkan rentang tanggal langsung dari halaman **Izin & sakit**. Penghapusan mencakup baris pengajuan di database dan file lampiran di bucket privat `leave-attachments`.

## Kriteria rentang tanggal

Pengajuan dihapus bila rentang tanggal izin/sakitnya bersinggungan dengan rentang yang dipilih:

- `end_date` pengajuan lebih besar atau sama dengan tanggal mulai, dan
- `start_date` pengajuan lebih kecil atau sama dengan tanggal selesai.

Rentang maksimal 366 hari. Panel penghapusan memiliki filter khusus status (semua/menunggu/disetujui/ditolak), jenis (semua/izin/sakit), dan kelas (berdasarkan pendaftaran efektif siswa pada `start_date` pengajuan). Filter tab daftar, select jenis daftar, dan pencarian di atas tidak membatasi penghapusan.

## Yang dihapus

- Baris `attendance_requests` pada rentang tersebut yang cocok dengan filter status, jenis, dan kelas (tanpa filter berarti semua siswa dan semua status).
- File lampiran terkait di bucket `leave-attachments`.

## Yang tidak dihapus

- Catatan kehadiran (`attendance`). Tautan `attendance_request_id` pada kehadiran yang menunjuk pengajuan terhapus dilepas menjadi `NULL`; status kehadiran tidak diubah.
- Siswa, kelas, pendaftaran, jadwal, kalender, dan tahun ajaran.
- Akun, perangkat, notifikasi, pengaturan sekolah, dan audit.

## Alur UI

1. Buka **Izin & sakit**, isi **Dari tanggal** dan **Sampai tanggal** (khusus Admin).
2. Panel **Hapus riwayat pengajuan** aktif setelah kedua tanggal valid. Atur filter status, jenis, dan kelas khusus penghapusan di dalam panel tersebut.
3. Dialog menampilkan dampak dari server: jumlah pengajuan, lampiran, siswa terdampak, pengajuan menunggu review, serta rincian jenis dan status sesuai filter.
4. Admin mengisi alasan (5 sampai 300 karakter) dan mengetik `HAPUS DATA PENGAJUAN`.
5. Tombol konfirmasi nonaktif bila tidak ada pengajuan pada rentang tersebut.
6. Setelah RPC berhasil, klien menghapus lampiran dari Storage. Bila pembersihan lampiran gagal, data pengajuan tetap terhapus dan UI menampilkan peringatan.

## Kontrak RPC

- `rpc_request_delete_impact(p_start_date, p_end_date, p_status, p_request_type, p_class_id)` — khusus Admin; mengembalikan jumlah `requests`, `attachments`, `students`, `pending`, `by_type`, dan `by_status` sesuai filter.
- `rpc_delete_attendance_requests_range(p_start_date, p_end_date, p_reason, p_confirmation, p_idempotency_key, p_status, p_request_type, p_class_id)` — khusus Admin; melepas tautan kehadiran, menghapus pengajuan sesuai filter dalam satu transaksi, mendukung idempotensi, dan menulis audit `attendance_request.delete_range`. Data hasil memuat `attachment_paths` agar klien dapat membersihkan Storage.

Kebijakan RLS `leave_attachments_delete_admin` pada `storage.objects` hanya mengizinkan Admin menghapus file dari bucket `leave-attachments`.

## Verifikasi

- Migrasi: `supabase/migrations/0071_delete_attendance_requests_range.sql` dan `supabase/migrations/0072_delete_range_filters.sql` (filter status/jenis/kelas).
- Smoke test: `supabase/tests/database/delete_requests_range_smoke.sql` dan `delete_range_filters_smoke.sql` (hak akses, validasi, dampak, filter, penghapusan dalam rentang, data di luar rentang/filter, pelepasan tautan kehadiran, audit, idempotensi; diakhiri rollback).
- Unit test: `src/features/requests/delete-requests-range.test.ts` dan `src/features/audit/actions.test.ts`.
- Gerbang lulus: typecheck, lint, 116 unit test, build, `npm audit --omit=dev` (0 kerentanan).
