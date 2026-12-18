# Presisi7: Bolos otomatis dan notifikasi wali kelas

Status per 16 Desember 2026.

## Tujuan

Menutup celah siswa yang sudah scan masuk lalu pulang tanpa scan. Sebelumnya catatan seperti ini tetap `hadir` selamanya, sehingga laporan tidak mencerminkan siswa yang meninggalkan sekolah tanpa tercatat.

## Perilaku

Job `rpc_mark_daily_alpa` berjalan tiap jam pukul :05 WIB. Setelah cutoff kelas terlewati:

| Kondisi | Status akhir | Event |
| --- | --- | --- |
| Tidak ada catatan kehadiran | `alpa` | `auto_alpa` |
| Check-in ada, check-out kosong, scan pulang diwajibkan | `bolos` | `auto_bolos` |
| Check-in ada, scan pulang tidak diwajibkan | tetap `hadir`/`terlambat` | tidak ada |
| Sudah izin, sakit, alpa, atau bolos | tidak diubah | tidak ada |
| Izin datang terlambat disetujui, belum check-in sampai `partial_at` | `alpa` | `auto_alpa` (basis `late_arrival_partial_at`) |
| Izin datang terlambat disetujui, sudah check-in dalam batas, tidak check-out | `bolos` | `auto_bolos` |
| Izin datang terlambat masih `pending` (belum diputuskan TU/Admin) | tidak diubah | tidak ada |

Saat berubah menjadi bolos:

- `check_in_at` dipertahankan, `check_out_at` tetap kosong.
- Metadata event menyimpan `previous_status`, `cutoff`, `cutoff_basis`, `schedule_id`, dan `run_id`.
- `job_runs.detail` memuat `alpa` dan `bolos` terpisah dari total `processed`.

Siswa yang sudah bolos tidak dapat scan pulang karena scanner menolak status selain `hadir`/`terlambat`. Admin atau Staff TU mengoreksi lewat tab Harian dengan alasan; koreksi mempertahankan waktu check-in yang ada.

## Notifikasi

Trigger `attendance_notify_absence` pada `public.attendance` mengirim notifikasi in-app ke wali kelas kelas siswa saat status menjadi `alpa` atau `bolos`.

- Jenis: `attendance.alpa` atau `attendance.bolos`.
- Penerima: `classes.homeroom_teacher_id` yang profilnya aktif.
- Tautan: `/laporan`.
- Metadata: `attendance_id`, `student_id`, `class_id`, `attendance_date`, `status`.
- Hanya baris yang dibuat/diubah dalam 10 menit terakhir. Ini menjaga pemulihan backup data lama tidak membanjiri lonceng, tetapi koreksi manual yang baru juga memberi tahu wali kelas.
- Status yang tidak berubah tidak mengirim notifikasi ulang; menjalankan job berkali-kali aman.

## Batasan

- Notifikasi tidak dikirim ke Admin/Staff TU; mereka dapat memantau laporan dan job.
- Sekolah yang menonaktifkan scan pulang tidak menghasilkan bolos otomatis.
- Wali kelas yang belum diisi pada kelas tidak menerima notifikasi.

## Verifikasi

- `supabase/tests/database/alpa_after_checkout_smoke.sql` mencakup: alpa, bolos, check-in dipertahankan, event `auto_bolos`, notifikasi alpa/bolos, tidak ada duplikasi saat run ulang, dan fallback saat scan pulang dimatikan.
- `supabase/tests/database/late_arrival_lifecycle_smoke.sql` mencakup: cutoff per `partial_at` izin datang terlambat, alpa setelah batas izin tanpa check-in, terlambat saat check-in dalam batas, bolos saat tidak check-out, notifikasi, dan laporan harian `Belum dicatat`.
- Migrasi: `0066_auto_bolos_event_type.sql`, `0067_auto_bolos_and_notifications.sql`, dan `0069_late_arrival_report_status.sql`.
