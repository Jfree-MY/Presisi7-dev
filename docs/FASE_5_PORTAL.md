# Presisi7: Portal Siswa

Status per 10 Desember 2026. Halaman `/portal` membuka akses mandiri untuk akun siswa: riwayat kehadiran pribadi, jadwal, pengajuan izin/sakit, dan ganti kata sandi sendiri.

## Akses

- Siswa login memakai NIS + kata sandi. Setelah login, pengguna dengan role `siswa` diarahkan langsung ke `/portal`.
- Membuka `/dashboard` sebagai siswa akan dialihkan ke `/portal`.
- Navigasi hanya menampilkan menu yang sesuai role. Akun siswa melihat **Portal saya** dan **Pengajuan**; menu admin, TU, dan guru tidak tampil.
- Penyaringan navigasi hanya untuk kenyamanan. Otorisasi tetap ditegakkan di server melalui RLS dan RPC, sehingga membuka URL langsung tidak membuka data milik siswa lain.

## Fitur

### Riwayat kehadiran

- Ringkasan bulan berjalan: hadir, terlambat, izin, sakit, alpa, bolos, dan tingkat kehadiran.
- Tingkat kehadiran mengikuti formula sekolah (`hadir_plus_terlambat` atau `hadir_only`).
- Pemilih bulan untuk melihat riwayat bulan lain. Bulan setelah bulan berjalan tidak dapat dipilih.
- Tabel riwayat memuat tanggal, status, jam masuk, dan jam pulang. Baris hari ini ditandai.
- Status hari ini tampil di kartu profil beserta jam masuk dan pulang.

### Jadwal

- Jadwal kelas siswa ditampilkan per hari, dengan fallback ke jadwal default sekolah.
- Hari ini ditandai dan ringkasan jam masuk, batas tepat waktu, serta jam pulang tampil di bawah daftar.

### Pengajuan izin/sakit

- Siswa dapat mengajukan izin/sakit untuk dirinya sendiri lewat tombol **Ajukan izin/sakit**.
- Dialog pengajuan memakai siswa yang sedang login tanpa pemilih siswa, sehingga tidak ada pilihan untuk mengajukan atas nama siswa lain.
- Tanggal pengajuan siswa dikunci ke hari ini menurut zona Asia/Jakarta. Input tanggal tidak ditampilkan, dan server menolak tanggal sebelum atau sesudah hari ini.
- Server tetap memeriksa `is_own_student`, pengaturan `allow_student_leave_request`, dan batas tanggal pengajuan siswa.
- Lima pengajuan terbaru tampil di portal beserta status review. Tautan **Lihat semua pengajuan** membuka `/pengajuan`.

### Ganti kata sandi

- Siswa dapat mengganti kata sandi sendiri dari panel **Keamanan akun**.
- Validasi: minimal 8 karakter, maksimal 72 karakter, dan konfirmasi harus cocok.
- Perubahan memakai `supabase.auth.updateUser`, sehingga berlaku langsung untuk login berikutnya.
- Admin tetap dapat mereset kata sandi siswa dari halaman `/akun` bila siswa lupa kata sandi.

## Implementasi teknis

- Halaman: `src/features/portal/portal-page.tsx`.
- Hook data: `src/features/portal/queries.ts`.
- Panel kata sandi: `src/features/portal/password-change-panel.tsx`.
- Ringkasan dan batas bulan: `src/features/portal/summary.ts` dengan unit test `summary.test.ts`.
- Data profil, enrollment, absensi, dan kalender dibaca langsung dengan RLS yang sudah membatasi siswa ke barisnya sendiri.
- `RequestDialog` menerima properti opsional `fixedStudent`; halaman `/pengajuan` tetap memakai pemilih siswa untuk admin, TU, dan wali kelas.
- `useLeaveRequests` menerima parameter `enabled` agar portal tidak memanggil RPC pengajuan untuk role non-siswa.
- Tidak ada migrasi baru. Struktur RLS dan RPC yang ada sudah mencakup role `siswa`.

## Verifikasi

- `npm run typecheck`, `npm run lint`, `npm test`, dan `npm run build` lulus. Total 17 unit test lulus, termasuk 4 test baru untuk ringkasan dan batas bulan.
- Uji browser dengan akun siswa:
  - Login NIS diarahkan ke `/portal`.
  - Nama, NIS, kelas, dan tahun ajaran tampil benar.
  - Status hari ini tampil sebagai Hadir beserta jam masuk dan pulang.
  - Rekap bulan berjalan: 2 hadir, 1 terlambat, 1 izin; tingkat kehadiran 75,0%.
  - Jadwal hari ini menampilkan jam kelas dan jam pulang.
  - Navigasi hanya berisi **Portal saya** dan **Pengajuan**.
  - Dialog pengajuan menampilkan siswa terkunci dan tidak memiliki pemilih siswa.
  - Pengajuan baru tersimpan dan tampil sebagai Menunggu di panel pengajuan.
  - Ganti kata sandi berhasil, sesi tetap aktif setelah muat ulang, dan login baru dengan kata sandi tersebut berhasil.
  - Membuka `/dashboard` sebagai siswa dialihkan ke `/portal`.
  - Membuka `/akun` sebagai siswa menampilkan batas akses.
  - Login admin tetap menampilkan seluruh menu staf dan menu **Portal saya** tidak muncul.
- Uji mobile 390 px: tidak ada overflow horizontal, menu navigasi menampilkan dua menu siswa.
- 0 console error.
- Fixture absensi, jadwal, pengajuan, idempotency, dan audit uji sudah dibersihkan. Kata sandi siswa direset kembali ke kata sandi acak.

## Sisa pekerjaan

1. ~~Notifikasi pengajuan dan alpa.~~ Selesai: notifikasi in-app (migrasi `0039`/`0040`), tanpa email/WA sesuai keputusan produk.
2. ~~Optimasi bundle dengan lazy-load route berat.~~ Selesai pada FASE 11: seluruh route dimuat bertahap.
