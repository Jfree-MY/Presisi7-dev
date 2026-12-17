# Presisi7: Model Akun Master dan Siswa

Status per 10 Desember 2026. Perubahan ini menyiapkan pemisahan akun master (staf) dan akun siswa sebelum modul pengajuan dilanjutkan.

## Peran yang dipakai

| Jenis akun | Login | Role internal | Hak akses |
| --- | --- | --- | --- |
| Admin | Email + password | `admin` | Operator penuh: data master, akun, jadwal, kalender, QR, perangkat, laporan, review pengajuan |
| Staff TU | Email + password | `petugas_tu` | Monitoring kehadiran, cetak laporan, setujui/tolak pengajuan izin/sakit |
| Guru / Wali Kelas | Email + password | `wali_kelas` | Monitoring kehadiran dan laporan kelas binaan |
| Siswa | NIS + password | `siswa` | Login portal siswa (UI portal menyusul) |

Role lama dinormalisasi oleh migrasi `0028_account_model.sql`: `kepala_sekolah` menjadi `admin`, `petugas_piket` menjadi `petugas_tu`. Nilai enum lama tetap ada untuk riwayat, tetapi tidak dipakai untuk akun baru.

## Alur operasional

1. Admin membuat akun master di `/akun`, satu per satu atau impor `.xlsx` (`full_name`, `email`, `role`).
2. Admin mengimpor akun siswa di `/akun` (`nis`, `full_name`, `gender`, `password`). Siswa baru otomatis dibuat, siswa lama dihubungkan ke akun login.
3. Admin menyiapkan tahun ajaran aktif, kalender, jadwal, dan kelas beserta wali kelas di menu terkait.
4. Admin memilih siswa di halaman Kelas, lalu memakai tombol **Masukkan ke kelas** untuk enrollment massal.
5. QR per kelas, perangkat scanner, absensi, dan laporan berjalan seperti sebelumnya.

## Implementasi

- Halaman `/akun` hanya untuk admin, dengan tab **Akun master** dan **Akun siswa**.
- Akun master satu per satu memakai Edge Function `admin-create-user`; impor massal memakai `admin-create-master-accounts` per 20 baris (maksimal 100 akun per impor). Password sementara dibuat otomatis dan hanya tampil sekali.
- Impor akun siswa dan akun master diproses per 20 baris dengan beberapa permintaan paralel, dan di dalam Edge Function tiap baris diproses paralel (batas 4) serta data siswa yang sudah ada diperiksa dalam satu kueri. Dialog menampilkan progres jumlah akun yang sudah diproses.
- Akun siswa memakai Edge Function `admin-create-student-accounts`. Alias login siswa diturunkan dari NIS dengan SHA-256 dan domain internal, sama dengan kontrak login di `src/lib/auth-alias.ts`.
- `rpc_list_student_accounts` menampilkan NIS, nama, kelas aktif, status akun, dan `user_id`.
- `rpc_enroll_students` memasukkan hingga 200 siswa ke kelas pada tahun ajaran aktif, menangani enrollment yang sudah ada, dan mencatat audit.
- Halaman Kelas memiliki **Impor grup** untuk memasukkan siswa ke kelas tertentu berdasarkan daftar NIS dari file `.xlsx`.
- Admin dapat **reset password**, **aktifkan/nonaktifkan**, dan **hapus akun** secara massal. Tombol aksi muncul setelah akun dipilih lewat checkbox.
- Tersedia **Pilih semua** pada daftar akun master dan akun siswa untuk menjalankan aksi massal.
- Akun master memiliki pencarian nama akun, filter tipe akun (Admin, Staff TU, Guru/Wali Kelas), dan tabel kolom Nama Lengkap, Email, Role, Status.
- Tombol aksi massal pada akun master dan akun siswa tersusun 2x2 di tampilan mobile agar mudah ditekan.
- Akun siswa memiliki filter kelas, pilihan data tampil 25/50/100, dan kolom pencarian NIS/nama yang lebih lebar.
- Admin dapat **menghapus akun** master dan siswa secara massal lewat checkbox lalu tombol **Hapus terpilih**. Untuk akun siswa, data siswa, kartu QR, enrollment, kehadiran, dan pengajuan terkait ikut dihapus permanen.
- Admin dapat **mengubah nama dan email** akun master, serta **mengubah NIS, nama, dan kata sandi** akun siswa. Alias login siswa otomatis mengikuti NIS baru. Kata sandi siswa boleh dikosongkan bila tidak ingin diubah.
- Akun master (Admin, Staff TU, Guru/Wali Kelas) memiliki halaman **Akun saya** (`/akun-saya`) untuk melihat identitas akun dan **mengubah kata sandi sendiri**. Reset password oleh Admin tetap tersedia untuk akun Guru/Wali Kelas dan Staff TU.
- Admin dapat **mengubah nama kelas dan wali kelas** lewat tombol edit pada daftar kelas.
- Pada dialog anggota kelas tersedia aksi **Impor grup**, **Keluarkan siswa**, dan pencarian NIS manual. Ketik NIS pada kolom **Tambah siswa lewat NIS**, lalu tekan **Tambah** pada hasil yang cocok. Siswa yang sudah ada di kelas ditandai **Sudah di kelas**. Siswa yang sudah terdaftar di kelas lain ditandai **Sudah di kelas lain** dan tidak dapat ditambahkan; keluarkan dulu dari kelas asalnya. Siswa yang dikeluarkan akan tampil dengan kelas **Belum ditetapkan** di halaman Akun.
- Satu siswa hanya boleh memiliki satu kelas aktif. RPC `rpc_enroll_students` menolak perpindahan kelas langsung dan mengembalikan alasan berisi nama kelas asal.
- Satu wali kelas hanya boleh terdata pada satu kelas per tahun ajaran. Form tambah dan ubah kelas menyembunyikan wali kelas yang sudah dipakai, dan RPC `rpc_create_class` serta `rpc_update_class` menolak penugasan ganda dengan pesan yang menyebutkan kelas asal. Migrasi `0035_class_integrity_rules.sql` menambahkan indeks unik `classes_homeroom_unique_idx`.
- Halaman Data master dipecah menjadi **Tahun ajaran** (`/tahun-ajaran`) dan **Kelas** (`/kelas`). Halaman Kelas hanya untuk tambah kelas, impor anggota grup, dan melihat anggota kelas. Tambah, hapus, aktif, dan nonaktif siswa hanya dilakukan dari halaman Akun.
- Impor akun memakai beberapa permintaan paralel dengan batas konkurensi, sehingga impor master dan siswa lebih cepat.
- Akun guru tetap tersedia di daftar wali kelas untuk dipilih saat membuat kelas. Pembuatan akun dipusatkan di `/akun`.
- Login memakai email untuk akun master dan NIS untuk akun siswa.

## Verifikasi

- `npm run typecheck`, `npm run lint`, `npm test`, `npm run build` lulus.
- Migrasi `0028_account_model.sql` diterapkan ke `Presisi7-dev`.
- Edge Function `admin-create-user` dan `admin-create-student-accounts` berhasil dideploy.
- Uji browser: membuat akun master baru, kredensial tampil sekali, impor akun master, membuat akun siswa, impor akun siswa, dan login siswa memakai NIS + password berhasil.
- Uji browser: reset password master dan siswa menampilkan password sementara baru; nonaktifkan mengubah status menjadi Nonaktif dalam waktu kurang dari 1 detik; aktifkan kembali mengembalikan status Aktif.
- Uji browser: mengubah nama dan email akun master berhasil; mengubah NIS dan nama akun siswa berhasil dan alias login mengikuti NIS baru.
- Uji browser: Admin mengubah kata sandi siswa lewat dialog edit; siswa berhasil login memakai kata sandi baru. Halaman **Akun saya** menampilkan profil Admin dan perubahan kata sandi sendiri berhasil, lalu login memakai kata sandi baru berhasil.
- Uji browser: reset password akun master oleh Admin tetap tersedia di halaman Akun.
- Uji browser: mengubah nama kelas dan wali kelas berhasil.
- Uji browser: tambah anggota lewat dialog Anggota membuka impor grup dengan kelas terpilih; mengeluarkan siswa menghapus enrollment dan kelas pada akun siswa menjadi **Belum ditetapkan**.
- Uji browser: pencarian NIS manual di dialog Anggota menemukan siswa dan menampilkan kelas asal. Siswa yang sudah terdaftar di kelas lain ditandai **Sudah di kelas lain** dengan tombol nonaktif, sehingga tidak dapat dipindahkan tanpa dikeluarkan lebih dulu. NIS yang tidak ada menampilkan pesan tidak ditemukan. Dialog tetap tanpa overflow di mobile 390 px.
- Uji RPC: `rpc_enroll_students` menolak siswa yang sudah punya kelas aktif dengan alasan **Siswa sudah terdaftar di kelas XI TKJ 1** dan enrollment siswa tidak berubah.
- Uji RPC: `rpc_create_class` dan `rpc_update_class` menolak wali kelas yang sudah dipakai kelas lain dengan pesan yang menyebut kelas asal; tidak ada kelas baru yang terbentuk.
- Uji browser: pilihan wali kelas pada tambah kelas dan ubah kelas lain tidak memuat wali kelas yang sudah terdata; kelas yang memakai wali tersebut tetap menampilkan namanya saat diedit.
- Uji browser: aksi massal reset password, nonaktifkan, aktifkan, dan hapus berhasil untuk beberapa akun master sekaligus dan untuk akun siswa.
- Uji browser: filter tipe akun master, filter kelas siswa, pilihan data tampil 25/50/100, dan pencarian NIS/nama berfungsi.
- Uji browser: penghapusan massal lewat checkbox menghapus akun master dan akun siswa. Akun siswa yang memiliki kartu QR ikut menghapus data siswa dan token QR tanpa terblokir.
- Uji browser: halaman `/tahun-ajaran` hanya menampilkan pengelolaan tahun ajaran, halaman `/kelas` hanya menampilkan kelas, tombol **Impor grup**, dan dialog **Anggota** tanpa kontrol tambah/hapus/aktif/nonaktif siswa. Rute lama `/data-master` dialihkan ke `/kelas`.
- Uji browser: menghapus akun siswa yang memiliki enrollment, kartu QR, absensi, dan event kehadiran menghapus seluruh data terkait dari database. Data siswa lain tidak berubah.
- Uji browser: impor 3 akun master selesai sekitar 2 detik dengan 3 kredensial tampil benar.
- Uji browser: **Impor grup** memasukkan 1 siswa ke kelas dari daftar NIS dan melaporkan 1 NIS yang tidak ditemukan.
- Body halaman terkunci saat dialog impor terbuka, sehingga halaman di belakang popup tidak ikut bergeser.
- Uji enrollment massal: memilih siswa di halaman Kelas lalu **Masukkan ke kelas** berhasil dan menampilkan notifikasi.
- Data uji akun dibersihkan kembali; jumlah profil dan siswa kembali seperti semula.

## Sisa pekerjaan akun

1. ~~Notifikasi hasil review pengajuan dan alpa yang terbentuk.~~ Selesai sebagai notifikasi in-app (migrasi `0039`/`0040`).
