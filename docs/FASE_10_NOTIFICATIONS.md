# Presisi7: Notifikasi Dalam Aplikasi

Status per 16 Desember 2026. Semua role menerima notifikasi di dalam aplikasi. Tidak ada email, WhatsApp, atau web push pada fase ini.

## Yang memicu notifikasi

| Kejadian | Penerima |
| --- | --- |
| Pengajuan izin/sakit baru | Admin, kepala sekolah, Staff TU, dan wali kelas siswa tersebut |
| Pengajuan disetujui atau ditolak | Siswa pemilik pengajuan, akun siswa, wali kelas, dan pengaju |
| Siswa tercatat alpa atau bolos | Wali kelas kelas siswa tersebut |
| Akun baru dibuat | Pemilik akun baru (sambutan dan pengingat ganti kata sandi) |

Pembuat pengajuan tidak menerima notifikasi untuk pengajuannya sendiri. Admin yang menyetujui tidak menerima notifikasi keputusan yang ia buat.

## Tampilan

- Tombol lonceng ada di topbar untuk semua role.
- Badge merah menampilkan jumlah belum dibaca, dibatasi `9+`.
- Panel menampilkan 50 notifikasi terbaru, waktu dalam zona Asia/Jakarta, dan label jenis.
- Klik satu notifikasi menandainya sudah dibaca lalu membuka tautan terkait.
- Tombol **Tandai semua** menandai seluruh notifikasi pengguna sebagai dibaca.
- Panel menutup dengan tombol Escape, klik di luar, atau setelah memilih notifikasi.
- Di layar sempit panel menjadi lembar penuh di bawah topbar.

## Backend

- Tabel `public.notifications` menyimpan penerima, jenis, judul, isi, tautan, metadata, status baca, dan waktu baca.
- RLS hanya mengizinkan pengguna membaca baris miliknya sendiri.
- Klien tidak memiliki hak INSERT, UPDATE, atau DELETE langsung.
- Notifikasi ditulis oleh trigger `security definer` di `attendance_requests`, `profiles`, dan `attendance`.
- Untuk `attendance`, notifikasi `attendance.alpa`/`attendance.bolos` hanya dikirim bila baris baru dibuat atau status berubah menjadi alpa/bolos dalam 10 menit terakhir. Batas ini mencegah pemulihan backup data lama membanjiri notifikasi. Wali kelas yang tidak aktif tidak menerima notifikasi.
- Penandaan baca memakai RPC `rpc_mark_notification_read` dan `rpc_mark_all_notifications_read`.
- Perubahan masuk lewat Supabase Realtime pada tabel `notifications`, sehingga badge diperbarui tanpa memuat ulang halaman.
- Migrasi terkait: `0039_notifications.sql`, `0040_notification_recipients.sql`, dan `0067_auto_bolos_and_notifications.sql`.

## Kriteria verifikasi

- Pengajuan baru menghasilkan notifikasi untuk Admin, Staff TU, dan wali kelas, tetapi tidak untuk pengaju.
- Persetujuan menghasilkan notifikasi untuk siswa dan wali kelas, tetapi tidak untuk admin yang menyetujui.
- Alpa dan bolos baru menghasilkan notifikasi untuk wali kelas; run ulang job tidak menggandakan notifikasi.
- Siswa hanya melihat notifikasi miliknya; upaya membaca atau menandai notifikasi pengguna lain gagal.
- Insert/update langsung ke `notifications` sebagai `authenticated` ditolak.
- Tanda baca bersifat idempoten dan `Tandai semua` hanya mengubah baris milik pengguna.
- Lonceng menampilkan badge yang benar, panel terbuka, dan badge hilang setelah semua dibaca.
- `supabase/tests/database/notifications_smoke.sql` lulus dan rollback bersih.
- `npm run test:e2e` mencakup langkah membuka dan menutup panel notifikasi.
