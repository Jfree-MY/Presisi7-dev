# Presisi7: Alur verifikasi izin dan sakit

Status per 14 Desember 2026.

## Aturan pengajuan

| Jenis | Rentang | Catatan |
| --- | --- | --- |
| Izin | Maksimal 1 hari | Siswa: hari ini sampai 7 hari ke depan. Wali/TU/Admin: satu tanggal di tahun ajaran aktif. |
| Sakit | Sesuai surat/rekomendasi dokter | Tanpa batas jumlah hari tetap. Siswa tidak dapat memulai tanggal di masa depan. Harus di dalam tahun ajaran aktif. |

Lampiran tetap **opsional** (JPG, PNG, atau PDF maksimal 2 MB). Pengajuan tidak boleh tumpang tindih dengan pengajuan pending/approved lain.

## Alur persetujuan

1. **Siswa/wali/TU/Admin mengajukan** izin atau sakit.
2. **Wali kelas memverifikasi** pengajuan siswa kelas binaannya. Verifikasi tidak mengubah kehadiran. Wali juga dapat langsung menolak.
3. **TU/Admin memberi keputusan akhir**. Persetujuan hanya bisa dilakukan setelah pengajuan diverifikasi. TU/Admin dapat memverifikasi sendiri bila perlu, lalu menyetujui.
4. Persetujuan menulis `attendance` untuk tanggal terkait, melewati hari libur dan tanggal tanpa enrollment, serta tetap mengikuti aturan penimpaan kehadiran yang sudah ada. Catatan review tersimpan.
5. Penolakan dapat dilakukan wali (tahap verifikasi) atau TU/Admin (tahap akhir).

Status yang terlihat di UI:

- `Menunggu wali`, pengajuan pending dan belum diverifikasi.
- `Menunggu TU/Admin`, pengajuan pending dan sudah diverifikasi.
- `Disetujui` / `Ditolak` setelah keputusan akhir.

## Database

Migration `0057_request_verification_flow.sql`:

- Kolom `verified_by`, `verified_at`, `verification_notes` pada `attendance_requests`, dengan constraint pasangan dan index parsial untuk antrean verifikasi.
- `rpc_submit_attendance_request` diperbarui: izin satu hari, aturan tanggal siswa per jenis, batas tahun ajaran aktif.
- RPC baru `rpc_verify_attendance_request`.
- `rpc_review_attendance_request`: wali hanya boleh menolak; approve wajib `verified_at` tidak null.
- `rpc_list_attendance_requests`: mengembalikan data verifikasi, nama verifikator, dan `verification_stage`.

Migration `0058_request_attachment_homeroom.sql` memberi wali kelas akses baca lampiran hanya untuk pengajuan siswa di kelas binaannya, lewat policy Storage dan helper `presisi7_private.can_read_leave_attachment`.

## UI

- Dialog pengajuan menyesuaikan jenis: izin satu tanggal, sakit rentang tanggal.
- Daftar pengajuan menampilkan tahap verifikasi, nama/waktu verifikator, catatan verifikasi, serta tombol **Verifikasi**, **Setujui**, atau **Tolak** sesuai tahap dan peran.
- Portal siswa menampilkan `Menunggu wali` atau `Menunggu TU` pada pengajuan pending.
- Notifikasi `request.verified` dikirim ke TU/Admin dan siswa saat wali memverifikasi.

## Verifikasi

- `supabase/tests/database/request_verification_smoke.sql`: izin dua hari ditolak, izin satu hari diterima, wali dapat verifikasi tetapi tidak dapat menyetujui, TU/Admin tidak dapat menyetujui sebelum verifikasi, lalu berhasil setelah verifikasi; daftar memuat `verification_stage`.
- Unit test, typecheck, lint, dan build harus lulus.
- Browser: dialog izin hanya satu tanggal, sakit dua tanggal, tombol verifikasi muncul untuk pengajuan belum diverifikasi, setelah verifikasi status berubah menjadi Menunggu TU/Admin dan tombol Setujui muncul.
