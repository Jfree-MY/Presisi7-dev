# Product Requirements Document (PRD) — Presisi7

> **Versi:** 2.0.0  
> **Status:** Baseline Revisi — siap menjadi acuan implementasi setelah keputusan terbuka pada §3 disahkan  
> **Tanggal revisi:** 7 Desember 2026  
> **Zona waktu bisnis:** `Asia/Jakarta` (WIB, UTC+07:00)  
> **Bahasa produk:** Indonesia  
> **Platform:** Web responsif, scanner kiosk, portal siswa  
> **Basis revisi:** PRD Presisi7 v1.1 dan `0001_initial_schema.sql`

---

## 0. Tujuan dan aturan membaca dokumen

Dokumen ini menggantikan PRD v1.1 sebagai spesifikasi produk dan teknis. Keputusan produk yang sudah jelas pada v1.1 dipertahankan kecuali dinyatakan berubah pada dokumen ini. Rincian yang sebelumnya belum didefinisikan kini diberi kontrak yang dapat diuji.

Label persyaratan:
- **MUST**: wajib sebelum fitur dinyatakan selesai/production-ready.
- **SHOULD**: sangat dianjurkan; penyimpangan harus dicatat sebagai keputusan teknis.
- **MAY**: opsional dan tidak boleh menghambat rilis inti.

Prinsip untuk AI coding agent:
1. Baca PRD ini dan migrasi yang relevan sebelum mengubah kode.
2. Jangan mengarang nama tabel, kolom, enum, RPC, atau response contract.
3. Jangan mengubah aturan bisnis tanpa memperbarui PRD dan pengujian.
4. Jangan menaruh `SUPABASE_SERVICE_ROLE_KEY`, secret cron, QR raw token, atau device secret di source code, log, telemetry, maupun bundle frontend.
5. Semua migrasi harus dapat diterapkan secara berurutan pada database kosong dan diuji pada database lokal/staging.
6. Tidak boleh ada `TODO`, placeholder, `any`, atau stub yang dilaporkan sebagai fitur selesai.

## 1. Ringkasan produk

Presisi7 adalah sistem informasi kehadiran siswa berbasis kartu QR untuk sekolah SD, SMP, SMA, dan SMK. Sistem mengelola master siswa dan kelas, scan masuk/pulang, pencatatan manual, pengajuan izin/sakit, penetapan alpa, kartu QR, perangkat scanner, dashboard, laporan, audit, dan portal siswa.

### 1.1 Tujuan
- Mencatat kehadiran secara akurat dan dapat ditelusuri.
- Mengurangi input manual dan kesalahan pencatatan.
- Menyediakan informasi kehadiran sesuai kewenangan pengguna.
- Menjaga histori akademik dan absensi tetap utuh.
- Menyediakan proses operasional yang tetap aman ketika request gagal, berulang, atau bersamaan.

### 1.2 Di luar cakupan rilis inti
- Payroll, pembayaran sekolah, nilai akademik, LMS, dan komunikasi dua arah penuh.
- Pengenalan wajah/biometrik.
- Offline attendance queue atau sinkronisasi scan tertunda. Saat offline, scan harus ditolak dan tidak boleh mengklaim sukses.
- Multi-tenant SaaS lintas sekolah dalam satu database. Model data rilis inti adalah satu sekolah per Supabase project.

## 2. Keputusan produk yang dipertahankan dan diperjelas

| Area | Keputusan v2.0 |
|---|---|
| Jenjang | `grade_level` 1–12; label kelas bebas, misalnya `4A` atau `XI TKJ 1`. |
| Tahun pelajaran | Maksimal satu tahun pelajaran aktif; tanggal operasional harus berada dalam rentang tahun pelajaran yang sesuai. |
| Rekap harian | Satu baris `attendance` per siswa per tanggal WIB. Scan masuk dan pulang dicatat sebagai dua event terpisah pada baris yang sama. |
| Scan pulang | `require_checkout_scan=true` secara default. Jika `false`, scan kedua ditolak dengan `ALREADY_RECORDED`; mode pulang disembunyikan di UI. |
| Status hadir | Server menentukan `hadir` atau `terlambat` dari waktu server WIB dan jadwal efektif. Client tidak boleh mengirim status hasil perhitungan. |
| Alpa | Cron setiap jam pukul :05 WIB. Batas efektif kelas adalah `check_out_end` jadwal efektif bila scan pulang diwajibkan; jika tidak, fallback ke waktu yang lebih akhir antara `default_alpa_cutoff_time` dan `check_in_end`. |
| Bolos | Hanya penetapan manual oleh `admin`, `petugas_tu`, atau `petugas_piket`, dengan alasan minimal 5 karakter. Tidak pernah ditetapkan otomatis hanya karena tidak scan pulang. |
| Izin/sakit | Pengajuan oleh `admin`, `petugas_tu`, `wali_kelas` untuk kelas binaan, dan siswa untuk dirinya jika toggle aktif. Persetujuan oleh `admin` atau `petugas_tu`. |
| Lampiran medis | Bucket privat, maks 2 MiB, MIME allowlist JPEG/PNG/PDF. Kepala Sekolah tidak memiliki akses ke file, path, signed URL, atau isi lampiran. |
| Koneksi | Online wajib untuk scan dan mutasi. UI menampilkan `OfflineBanner` dan memblokir aksi mutasi saat offline. |
| Akun siswa | Akun dibuat dengan identitas internal unik berbasis NIS. Password awal harus acak individual; aktivasi/reset wajib dilakukan melalui alur aman. Dilarang memakai satu password standar bersama. |
| Role | Enam role: `admin`, `kepala_sekolah`, `petugas_tu`, `petugas_piket`, `wali_kelas`, `siswa`. |

## 3. Keputusan terbuka yang harus disahkan pemilik produk

Implementasi tidak boleh menebak keputusan berikut. Default rekomendasi ditulis agar keputusan mudah diambil.

| ID | Pertanyaan | Rekomendasi default | Dampak |
|---|---|---|---|
| DEC-01 | Apakah satu siswa dapat mempunyai lebih dari satu sesi/jadwal pada hari yang sama? | Tidak untuk rilis inti; tetap satu rekap harian dan satu check-in/check-out. | Jika ya, ubah unique key dan model sesi sebelum migrasi produksi. |
| DEC-02 | Apakah scan masuk terlambat setelah `check_in_end` tetap diterima? | Ditolak dengan `OUTSIDE_CHECKIN_WINDOW`; alpa diproses cron. | Menentukan batas scan dan UX petugas. |
| DEC-03 | Apakah pengajuan izin/sakit boleh dibuat setelah tanggal kejadian? | Ya, tetapi harus ditandai sebagai pengajuan retrospektif dan memerlukan persetujuan. | Memengaruhi audit dan aturan konflik attendance. |
| DEC-04 | Apakah siswa memakai email sungguhan atau alias internal Supabase Auth? | Alias internal yang tidak dipakai untuk email delivery; reset dilakukan oleh admin/alur terverifikasi. | Menentukan konfigurasi Auth dan komunikasi kredensial. |
| DEC-05 | Apakah sekolah memerlukan notifikasi WA/email? | Tidak termasuk rilis inti; siapkan event/outbox agar dapat ditambahkan kemudian. | Menentukan integrasi eksternal dan biaya. |
| DEC-06 | Apakah satu Supabase project selalu mewakili satu sekolah? | Ya. | Jika multi-sekolah, seluruh tabel perlu `school_id`, RLS tenant isolation, dan pengujian lintas tenant. |

## 4. Pengguna, role, dan otorisasi

### 4.1 Definisi role
- `admin`: administrator sistem sekolah; konfigurasi, master data, user, perangkat, kartu QR, laporan, dan mutasi yang diizinkan.
- `kepala_sekolah`: baca dashboard dan analitik agregat; tidak mengakses data medis, lampiran, catatan privat, atau endpoint yang mengungkapnya.
- `petugas_tu`: operasional administrasi, master data terbatas sesuai matriks, verifikasi izin/sakit, laporan, dan koreksi absensi.
- `petugas_piket`: scan, input manual hari ini jika belum tercatat, dan mengubah `hadir`/`terlambat` hari ini menjadi `bolos` dengan alasan.
- `wali_kelas`: baca siswa, attendance, dan pengajuan kelas binaan; dapat mengajukan izin/sakit untuk siswa kelas binaan; tidak menyetujui pengajuan.
- `siswa`: baca profil, riwayat, jadwal yang relevan, dan membuat pengajuan miliknya sendiri jika fitur diaktifkan.

### 4.2 Matriks akses
`CRUD` di bawah berarti hanya melalui endpoint/RPC resmi, bukan direct table write.

| Modul | Admin | Kepala Sekolah | Petugas TU | Petugas Piket | Wali Kelas | Siswa |
|---|---|---|---|---|---|---|
| Dashboard hari ini | Penuh | Agregat RO | Penuh | Ringkasan operasional | Kelas binaan RO | - |
| Analitik | Penuh | Agregat RO | RO | - | Kelas binaan RO | - |
| Scan QR | Opsional | - | Opsional | Utama | - | - |
| Input manual hari ini | Ya + alasan | - | Ya + alasan | Ya, terbatas + alasan | - | - |
| Koreksi attendance | Ya + alasan | - | Ya + alasan | - | - | - |
| Set `bolos` | Ya + alasan | - | Ya + alasan | Terbatas + alasan | - | - |
| Pengajuan izin/sakit | Ya | - | Ya | - | Kelas binaan | Diri sendiri |
| Review izin/sakit | Ya | - | Ya | - | - | - |
| Master siswa/kelas/tahun | CRUD | - | Baca (kecuali keputusan tambahan) | - | Kelas binaan RO | - |
| Kartu QR | Terbit/cabut | - | Terbit/cabut | - | - | - |
| Jadwal/kalender | CRUD | Baca | Baca | Baca | Baca relevan | Baca relevan |
| Laporan | Penuh | Agregat tanpa medis | Penuh | Hari ini | Kelas binaan | - |
| User/perangkat | CRUD | - | Baca perangkat | - | - | - |
| Audit log | Baca | - | Baca terbatas | - | - | - |
| Portal siswa | - | - | - | - | - | Utama |

### 4.3 Aturan otorisasi wajib
1. Otorisasi diperiksa di server pada setiap RPC/Edge Function; menyembunyikan tombol bukan kontrol keamanan.
2. `auth.uid()` harus terhubung ke `profiles.id`, profil aktif, dan role yang diizinkan.
3. Role `wali_kelas` harus diverifikasi terhadap `classes.homeroom_teacher_id` dan enrollment aktif pada tanggal yang relevan.
4. Role `siswa` hanya dapat mengakses record dengan `students.user_id = auth.uid()`.
5. `kepala_sekolah` tidak boleh mendapat `SELECT` langsung atas `attendance_requests`, metadata lampiran, Storage object, atau API yang mengembalikan alasan medis.
6. `petugas_piket` tidak dapat mengubah attendance historis, mengoreksi jam, mengubah status selain aturan terbatas, atau mengakses endpoint koreksi umum.
7. Perubahan role, aktivasi/nonaktif user, pembuatan akun, dan penghapusan akun hanya melalui jalur admin yang diaudit.

## 5. Arsitektur dan stack wajib

### 5.1 Frontend
- React 19, Vite, TypeScript dengan `strict: true`.
- Tailwind CSS, shadcn/ui, `lucide-react`.
- `@tanstack/react-query` untuk server state.
- `react-hook-form`, `zod`, `@hookform/resolvers` untuk form dan validasi.
- `react-router-dom` untuk routing dan route guard.
- `html5-qrcode` untuk scanner; `qrcode` untuk generator QR.
- `recharts` untuk grafik; `jspdf` dan `jspdf-autotable` untuk PDF.
- `oxlint` dan pemeriksaan TypeScript wajib pada CI.

### 5.2 Backend
- Supabase PostgreSQL, Auth, RLS, Realtime, Storage, Edge Functions (Deno).
- Semua transaksi penting dilakukan dalam satu transaksi database melalui RPC. Edge Function bertugas sebagai boundary HTTP, validasi request, rate limit, dan pemanggilan RPC; jangan memecah transaksi database menjadi beberapa request terpisah.
- `service_role` hanya digunakan di server/Edge Function untuk operasi yang memang memerlukannya. Jangan menganggap service role sebagai pengganti validasi role bisnis.

### 5.3 Struktur direktori target
```text
public/
  logo.png
src/
  app/                 # router, providers, auth/session
  components/
    ui/                # shadcn/ui
    layout/            # AppShell, SlimNavRail, TopHeader, RightContextPanel
    shared/            # StatusBadge, ConfirmDialog, OfflineBanner, ErrorBoundary
  features/
    auth/ scanner/ dashboard/ students/ requests/
    schedules/ reports/ admin/ student-portal/
  lib/
    supabase.ts csv.ts date.ts validation.ts errors.ts
    types/database.types.ts
supabase/
  migrations/
    0001_extensions_enums_core.sql
    0002_integrity_indexes_triggers.sql
    0003_rls_grants_policies.sql
    0004_attendance_rpcs.sql
    0005_requests_qr_device_rpcs.sql
    0006_storage_realtime_cron.sql
  functions/
    scan-qr/ mark-daily-alpa/ admin-create-user/ admin-bulk-create-students/
  tests/
    database/ rls/ rpc/ edge/
  seed.sql
```

## 6. Domain model dan spesifikasi database

### 6.1 Tabel inti
Nama tabel inti dari baseline dipertahankan:
- `school_settings`
- `profiles`
- `academic_years`
- `classes`
- `students`
- `student_enrollments`
- `qr_tokens`
- `devices`
- `schedules`
- `school_calendar`
- `attendance_requests`
- `attendance`
- `attendance_events`
- `audit_logs`

### 6.2 Perubahan skema wajib dibanding SQL 0001

| Objek | Perubahan wajib | Alasan |
|---|---|---|
| `school_settings` | Pastikan tepat satu row melalui seed + constraint/guard; `updated_at` trigger. Tambahkan parameter versi kebijakan bila diperlukan. | RLS aktif tidak menjamin singleton memiliki data. |
| `profiles` | `role` dan `is_active` tidak boleh diubah oleh user sendiri; semua perubahan melalui admin RPC. | Mencegah privilege escalation. |
| `academic_years` | Validasi tidak ada rentang tahun pelajaran tumpang tindih; hanya satu aktif. | Indeks unik hanya mengatur satu flag aktif, bukan overlap tanggal. |
| `classes` | Gunakan FK komposit untuk memastikan `classes.academic_year_id` cocok dengan enrollment. | Mencegah kelas dan tahun akademik silang. |
| `student_enrollments` | Unique satu enrollment aktif per siswa/tahun; validasi `class_id` milik `academic_year_id`; perubahan enrollment tidak menghapus riwayat lama. | Konsistensi dan histori perpindahan. |
| `qr_tokens` | `ON DELETE CASCADE` diganti `RESTRICT`; satu token aktif per siswa melalui partial unique index; hash wajib format SHA-256 hex 64 karakter. | Histori token tidak hilang dan token aktif tidak ambigu. |
| `devices` | Hapus penyimpanan `device_code` plaintext; simpan `device_secret_hash`, `paired_at`, `revoked_at`, `revoked_by`, `last_seen_at`; secret hanya ditampilkan sekali. | Mengurangi dampak kebocoran database. |
| `schedules` | Definisikan semantik batas waktu, zona waktu, hari libur, dan aturan jadwal default/override; audit perubahan jadwal. | Constraint waktu saat ini belum menjelaskan perilaku bisnis. |
| `school_calendar` | `special_schedule` harus menunjuk jadwal yang valid; aturan prioritas dan cakupan kelas dijelaskan. | `schedule_id` tunggal belum menyelesaikan jadwal khusus per kelas. |
| `attendance_requests` | Tambahkan `updated_at`, metadata review yang konsisten, dan mekanisme penguncian/overlap transaksi. | Mencegah double submit/review bersamaan. |
| `attendance` | Tambahkan composite FK untuk konsistensi enrollment/class/year; `status` dan timestamp hanya diubah RPC; constraint kombinasi status/timestamp. | Snapshot harus valid dan tidak dapat dipalsukan. |
| `attendance_events` | Tambahkan `idempotency_key` unik (scoped), `request_id`/correlation id, dan constraint konsistensi student-attendance. | Mencegah event ganda dan mismatch siswa. |
| `audit_logs` | Tambahkan kategori/action terstandar, correlation id, actor role snapshot, reason rule, dan append-only enforcement. | Audit lebih dapat ditelusuri. |

### 6.3 Constraint dan integritas wajib
1. `attendance` unique `(student_id, attendance_date)` tetap berlaku selama DEC-01 menyatakan satu sesi harian.
2. `attendance.class_id` dan `attendance.academic_year_id` harus merupakan snapshot dari enrollment efektif pada tanggal tersebut; kombinasi harus valid terhadap kelas/tahun yang sama.
3. FK historis menggunakan `RESTRICT` atau soft delete. Jangan cascade-delete attendance, events, audit, atau QR history.
4. `attendance_events.student_id` wajib sama dengan `attendance.student_id`, ditegakkan dengan composite FK atau trigger constraint.
5. `attendance.status` harus konsisten dengan waktu dan event; contoh: `check_out_at` tidak boleh ada tanpa check-in yang valid.
6. `attendance_requests.start_date <= end_date`; rentang overlap harus ditolak untuk request `pending` atau `approved`, dengan penguncian per siswa agar aman dari race condition.
7. `reason` untuk mutasi absensi minimal 5 karakter setelah trim; alasan tidak boleh hanya whitespace.
8. Kolom JSONB tidak boleh menyimpan raw QR token, device secret, password, signed URL, atau lampiran medis mentah.
9. Tambahkan indeks untuk semua FK yang sering dipakai RLS dan query, serta kolom filter tanggal/kelas/status. Validasi dengan `EXPLAIN ANALYZE` menggunakan data representatif.
10. Tambahkan trigger `updated_at` untuk tabel mutable yang relevan; jangan gunakan trigger generik yang diam-diam memodifikasi tabel transaksional tanpa audit.

### 6.4 Soft delete dan retensi
- Siswa, user, kelas, perangkat, dan kartu dinonaktifkan/dicabut; bukan dihapus jika sudah memiliki histori.
- Hard delete hanya diperbolehkan untuk data yang belum direferensikan dan sesuai kebijakan retensi yang disahkan.
- Tetapkan jadwal retensi audit dan data pribadi sesuai kebijakan sekolah/regulasi yang berlaku; jangan menghapus audit otomatis tanpa persetujuan pemilik produk.

## 7. Keamanan database, RLS, dan Storage

### 7.1 General database security
1. Aktifkan RLS pada seluruh tabel yang dapat diakses API.
2. Buat policy eksplisit per tabel dan role; jangan mengandalkan “RLS enabled tanpa policy” sebagai rancangan akses final.
3. Cabut hak `INSERT`, `UPDATE`, `DELETE` langsung dari `anon` dan `authenticated` untuk `attendance`, `attendance_events`, `audit_logs`, `qr_tokens`, `devices`, `profiles.role`, dan tabel sensitif lainnya.
4. Semua fungsi `SECURITY DEFINER` harus menetapkan `search_path` eksplisit yang aman, memakai nama objek fully-qualified, memvalidasi `auth.uid()`/role, dan membatasi `EXECUTE` dengan `REVOKE` lalu `GRANT` kepada role database yang tepat.
5. Jangan pernah mempercayai `user_id`, `actor_id`, role, status, timestamp, atau `student_id` yang dikirim client jika dapat diturunkan dari sesi atau database.
6. `SECURITY DEFINER` tidak otomatis aman. Setiap fungsi wajib punya review threat model dan test unauthorized caller.
7. Gunakan `FORCE ROW LEVEL SECURITY` bila sesuai dengan owner model dan pastikan fungsi owner/maintenance tetap bekerja melalui desain yang disengaja.

### 7.2 RLS policy requirements
- `students`: admin/TU sesuai kebutuhan; wali kelas hanya siswa di kelas binaan; siswa hanya record sendiri.
- `student_enrollments`: dibatasi berdasarkan role dan kelas binaan; siswa hanya enrollment sendiri.
- `attendance`: admin/TU sesuai kewenangan; wali kelas kelas binaan; siswa milik sendiri; Kepala Sekolah hanya melalui agregat aman, bukan akses bebas ke detail.
- `attendance_events`: akses mengikuti attendance terkait; data metadata harus disanitasi agar tidak membocorkan token atau informasi sensitif.
- `attendance_requests`: admin/TU reviewer; wali kelas hanya pengajuan siswa kelas binaan; siswa hanya pengajuan sendiri. Kepala Sekolah tidak mendapat akses tabel ini.
- `qr_tokens`: tidak ada SELECT raw/hash untuk client umum; operasi hanya melalui RPC admin/TU yang berwenang.
- `devices`: admin CRUD melalui RPC; TU hanya read informasi non-secret; `device_secret_hash` tidak boleh terekspos.
- `audit_logs`: admin read; TU hanya subset terbatas sesuai matriks; tidak ada akses siswa/wali/piket/kepala sekolah.
- `profiles`: user hanya dapat membaca profil yang diizinkan; perubahan role dan status hanya admin.

### 7.3 Privasi medis dan kolom sensitif
RLS bekerja pada level baris, bukan menyembunyikan kolom. Karena itu:
- Kepala Sekolah tidak boleh query langsung tabel `attendance_requests`.
- Dashboard/analitik Kepala Sekolah menggunakan view atau RPC agregat yang hanya mengembalikan angka kategori yang disetujui dan tidak menyertakan nama, alasan, attachment path, review notes, atau metadata medis.
- Jangan membuat view `SECURITY DEFINER` tanpa review privilege dan filter yang setara dengan RLS.
- Signed URL hanya dibuat setelah server memvalidasi role dan kepemilikan/kelas. TTL 5 menit. URL tidak disimpan di database, audit payload, atau log.

### 7.4 Storage
- `leave-attachments`: private, maks 2 MiB, allowlist `image/jpeg`, `image/png`, `application/pdf`; validasi MIME dan signature file di server; nama object acak; path tidak memakai NIS/nama siswa.
- `school-assets`: public read; hanya admin dapat upload/update melalui endpoint aman; batasi tipe dan ukuran file.
- Upload harus memiliki batas kuota, validasi ukuran, dan cleanup file orphan yang tidak terhubung request.
- Kepala Sekolah tidak memiliki `SELECT`, `INSERT`, `UPDATE`, `DELETE`, maupun signed URL pada `leave-attachments`.

## 8. Kontrak backend dan alur transaksi

### 8.1 Standar umum API/RPC
- Semua endpoint menggunakan schema input/output Zod di frontend dan validasi server-side yang setara.
- Response sukses dan gagal menggunakan bentuk konsisten:
```json
{
  "success": true,
  "code": "ATTENDANCE_RECORDED",
  "message": "Kehadiran berhasil dicatat",
  "data": {},
  "correlation_id": "uuid"
}
```
- Response gagal tidak membocorkan keberadaan siswa, token, atau detail internal yang dapat dieksploitasi.
- Kode error minimum: `UNAUTHENTICATED`, `FORBIDDEN`, `VALIDATION_ERROR`, `NOT_FOUND`, `CONFLICT`, `IDEMPOTENCY_CONFLICT`, `ALREADY_RECORDED`, `OUTSIDE_CHECKIN_WINDOW`, `OUTSIDE_CHECKOUT_WINDOW`, `ERR_HOLIDAY`, `ERR_UNAUTHORIZED_DEVICE`, `INVALID_QR_TOKEN`, `TOKEN_REVOKED`, `STUDENT_INACTIVE`, `OFFLINE_NOT_ALLOWED`, `INTERNAL_ERROR`.
- Mutasi penting harus memiliki correlation id dan idempotency key.

### 8.2 `rpc_scan_qr_attendance`
**Caller:** `petugas_piket`, `admin`, `petugas_tu` melalui sesi/perangkat yang sah.  
**Input:** raw token, device id, device secret, mode (`auto|check_in|check_out`), idempotency key.  
**Larangan input:** `student_id`, attendance status, attendance date, recorded timestamp.

**Urutan transaksi server:**
1. Validasi sesi pemanggil, profil aktif, role, device aktif, dan hash device secret.
2. Terapkan rate limit per device/IP/identitas pemanggil. Jangan mencatat raw token.
3. Hash raw token dengan SHA-256 dan cari token aktif menggunakan perbandingan hash.
4. Validasi siswa aktif dan enrollment efektif pada tanggal WIB.
5. Ambil `clock_timestamp()` server; turunkan tanggal, jam, dan hari lokal memakai `Asia/Jakarta`.
6. Resolusi kalender: `holiday`/`no_school` menolak scan; `special_schedule` menggunakan jadwal override yang sah; selain itu gunakan jadwal kelas, lalu default sekolah.
7. Resolusi mode. Jika checkout tidak diwajibkan, paksa alur check-in tunggal dan tolak scan kedua.
8. Untuk check-in, pastikan waktu berada dalam rentang jadwal. Status `hadir`/`terlambat` ditentukan server dari batas `on_time_until` dan `late_grace_minutes` yang didefinisikan secara eksplisit. Default: sampai `on_time_until + grace` dianggap `hadir`; setelah itu sampai `check_in_end` dianggap `terlambat`.
9. Untuk check-out, pastikan ada check-in, belum checkout, dan waktu berada dalam `check_out_start..check_out_end`.
10. Insert/update `attendance`, insert `attendance_events`, dan audit keamanan yang relevan dalam satu transaksi.
11. Jika request berulang dengan idempotency key yang sama dan payload sama, kembalikan hasil sebelumnya; jika key sama dengan payload berbeda, `IDEMPOTENCY_CONFLICT`.
12. Update `devices.last_seen_at` hanya setelah autentikasi perangkat sukses.

**Output data:** nama siswa, NIS yang dimasking sesuai role, nama kelas, status hasil server, event type, waktu server WIB. Jangan kembalikan raw token atau hash.

### 8.3 `rpc_manual_or_correct_attendance`
**Caller:** admin/TU untuk koreksi; piket hanya jalur terbatas.  
**Input:** student id, tanggal, status baru, waktu opsional sesuai izin, alasan, idempotency key.

- Admin/TU: boleh membuat input manual dan koreksi sesuai aturan; alasan minimal 5 karakter.
- Piket: hanya tanggal hari ini WIB; boleh membuat record jika belum ada, atau mengubah status `hadir`/`terlambat` menjadi `bolos`. Tidak boleh mengubah timestamp, kelas snapshot, tanggal, atau status lain.
- Server mengambil actor dari `auth.uid()`; actor tidak diterima dari client.
- Perubahan attendance, attendance event, dan audit log wajib atomik.
- `old_data` dan `new_data` hanya memuat kolom bisnis yang diperlukan; hindari menyimpan data medis/rahasia.

### 8.4 `rpc_submit_attendance_request`
- Siswa hanya dapat submit untuk dirinya dan hanya jika `allow_student_leave_request=true`.
- Wali kelas hanya untuk siswa pada kelas binaan yang valid.
- Admin/TU sesuai matriks.
- Validasi jenis izin/sakit, rentang tanggal, alasan min. 5 karakter, ukuran dan metadata attachment.
- Cegah rentang overlap dengan request pending/approved melalui transaksi dengan row/advisory lock per siswa.
- File diunggah ke bucket privat terlebih dahulu; jika transaksi submit gagal, file orphan dijadwalkan untuk cleanup.

### 8.5 `rpc_review_attendance_request`
- Hanya admin/TU.
- Review hanya dapat dilakukan jika status masih `pending`; update bersyarat mencegah double approval.
- Saat approve, proses setiap hari belajar efektif dalam rentang request.
- Jika belum ada attendance atau status `alpa`, set `izin`/`sakit` dan kaitkan request.
- Jika sudah `hadir`/`terlambat`/`bolos`, jangan timpa otomatis; kembalikan `skipped_dates` dengan alasan non-medis yang aman.
- Jika sudah ada request approved lain atau konflik, transaksi harus menolak atau melaporkan konflik sesuai kebijakan; jangan membuat status ganda.
- Update status request, attendance, attendance_events, dan audit log atomik.
- Rejected request tidak membuat attendance.

### 8.6 QR token RPC
- `rpc_issue_qr_token`: admin/TU; generate 32 byte CSPRNG; simpan hanya SHA-256 hash; satu token aktif per siswa; raw token dikembalikan tepat sekali.
- `rpc_bulk_issue_qr_tokens`: admin/TU; mode `missing_only` atau `reissue_all`; seluruh operasi tervalidasi dan atomik per batch; tampilkan ringkasan sukses/gagal.
- `rpc_revoke_qr_token`: admin/TU; alasan wajib; set revoked metadata; audit atomik.
- Jangan pernah menaruh raw token di audit, log, analytics, URL query, atau telemetry.
- Token tidak mengandung NIS, UUID, nama, tanggal lahir, atau PII.

### 8.7 Device pairing
- Admin membuat pairing challenge sekali pakai dengan masa berlaku singkat.
- Perangkat melakukan pairing melalui endpoint khusus; server menyimpan hash secret, menampilkan secret hanya sekali.
- Frontend menyimpan secret di penyimpanan perangkat yang paling aman dan membatasi akses UI; jelaskan bahwa browser storage tetap dapat diekstrak oleh pengguna/perangkat yang terkompromi.
- Admin dapat revoke/rotate perangkat; semua scan perangkat revoked ditolak.
- `device_code` tidak boleh menjadi shared static password yang tidak pernah berubah.

### 8.8 Edge Functions
- `scan-qr`: boundary HTTP untuk validasi payload, rate limit, dan memanggil RPC transaksi.
- `mark-daily-alpa`: dipanggil scheduler terautentikasi; gunakan secret rotatable atau mekanisme autentikasi scheduler yang didukung platform. Secret tidak boleh ditulis di repo.
- `admin-create-user`: admin only; buat user dengan kredensial acak/undangan; jangan mengirim password default.
- `admin-bulk-create-students`: validasi CSV, preview, idempotent import, buat akun individual, dan hasilkan file kredensial sementara dengan akses satu kali.

### 8.9 Cron `mark-daily-alpa`
1. Scheduler berjalan tiap jam pukul :05 WIB (00:05–23:05), sehingga tetap mengikuti perubahan jadwal pulang tanpa perlu mengubah cron.
2. Validasi autentikasi scheduler dan cegah pemanggilan publik.
3. Abaikan hari `holiday`/`no_school`.
4. Resolusi jadwal efektif per kelas.
5. Jika `require_checkout_scan = true` dan jadwal punya `check_out_end`, `effective_cutoff = check_out_end`. Jika tidak, fallback `effective_cutoff = GREATEST(default_alpa_cutoff_time, check_in_end)`.
6. Jika waktu WIB sudah melewati cutoff, insert `alpa` hanya untuk siswa enrollment aktif yang belum memiliki attendance pada tanggal tersebut.
7. Tidak menimpa `hadir`, `terlambat`, `izin`, `sakit`, atau `bolos`. Siswa yang sudah check-in tetapi tidak check-out tetap `hadir`/`terlambat`.
8. Setiap record alpa menghasilkan event `auto_alpa`; audit job menyimpan ringkasan jumlah dan tanggal, bukan satu audit berisi data pribadi berlebihan.
9. Operasi harus idempotent: job yang berjalan ulang tidak menggandakan attendance/events.
10. Job menyimpan run id, mulai/selesai, jumlah diproses, jumlah gagal, dan error terstruktur tanpa PII.

## 9. Aturan bisnis waktu dan kalender

- Semua timestamp disimpan sebagai `timestamptz` UTC; tanggal bisnis dihitung server memakai `Asia/Jakarta`.
- Jangan memakai `current_date` tanpa memastikan timezone database/session. Gunakan konversi eksplisit dari timestamp server.
- Day of week memakai ISO: Senin=1 sampai Minggu=7.
- Urutan resolusi jadwal: jadwal khusus tanggal yang valid → override kelas → default sekolah. Jika jadwal khusus belum bisa dipetakan secara deterministik ke kelas, konfigurasi harus ditolak.
- Hari tanpa jadwal aktif tidak boleh diam-diam memakai jadwal lama; kembalikan error konfigurasi dan tampilkan alert admin.
- Grace period diterapkan hanya pada check-in; definisi inklusif/eksklusif batas waktu diuji pada detik sebelum, tepat pada, dan sesudah batas.
- DST tidak berlaku untuk WIB, namun konversi tetap harus menggunakan IANA timezone `Asia/Jakarta`, bukan offset hardcoded di kode frontend.

## 10. UI/UX dan design system

### 10.1 Visual
- Canvas `#F4F6FA`, surface `#FFFFFF`, border `#E2E8F0`.
- Primary `#2541E5`, accent `#0284C7`.
- Status: hadir `#16A34A`, terlambat `#D97706`, izin `#0E7490`, sakit `#7C3AED`, alpa `#DC2626`, bolos `#9F1239`.
- Kartu utama `rounded-2xl`; kontras teks dan komponen minimal WCAG 2.1 AA.
- Font UI Plus Jakarta Sans/Inter; angka waktu/NIS memakai tabular numerals.

### 10.2 Layout
- Desktop/tablet: SlimNavRail 88px, Main Workspace, Right Context Panel 320px hanya aktif default pada `/dashboard`.
- Mobile: drawer navigasi; portal siswa memakai bottom navigation.
- Panel kanan otomatis tersembunyi di halaman scanner, master data, laporan, dan pengaturan.

### 10.3 Halaman
1. `/login`: login, error generik, reset/aktivasi akun, tidak mengungkap apakah email/NIS terdaftar.
2. `/dashboard`: KPI, distribusi per kelas, status hari ini, tabel realtime, filter role-aware.
3. `/scan`: kamera, pemilih perangkat, mode kiosk, mode otomatis/masuk/pulang, hasil scan, counter hari ini, input manual terbatas.
4. `/students`: siswa, kelas, tahun ajaran, impor CSV preview, kartu QR.
5. `/requests`: pengajuan, review, lampiran signed URL untuk role yang berwenang, skipped dates.
6. `/settings`: jadwal, kalender, cutoff, checkout toggle, student request toggle, pengaturan sekolah.
7. `/reports` dan `/analytics`: laporan berdasarkan role; Kepala Sekolah hanya agregat non-medis.
8. `/portal`: riwayat pribadi, jadwal, pengajuan mandiri.
9. `/admin`: user, perangkat, audit, pengaturan operasional.

### 10.4 Proteksi UX wajib
- `ConfirmDialog` untuk aksi sensitif/destruktif, termasuk revoke token, reissue massal, koreksi, set bolos, approve/reject request.
- Skeleton loader, empty state, error state, retry yang aman, button loading state.
- Debounce scanner 3 detik untuk UX, tetapi jangan mengandalkannya sebagai pencegah duplikasi; idempotency dan constraint database tetap wajib.
- Saat offline, tampilkan `OfflineBanner` dan blokir semua mutasi; jangan menyimpan scan sebagai sukses lokal.
- Kamera harus dihentikan saat route berubah, modal terbuka, tab tidak aktif, atau user logout.
- Berikan akses keyboard, label form, focus management, dan pesan error yang dapat dibaca screen reader.
- Jangan menampilkan lampiran/alasan medis pada layar atau notifikasi Kepala Sekolah.

### 10.5 Ekspor
- Logo PDF dibaca dari `/logo.png` lokal; jangan hotlink.
- Kartu CR80 85.6mm × 54mm; cetak A4 8 kartu/halaman sesuai hasil uji printer.
- CSV wajib melakukan quoting RFC 4180 dan mitigasi formula injection untuk nilai yang setelah whitespace/control prefix diawali `=`, `+`, `-`, `@`, tab, CR, atau LF. Uji Excel/LibreOffice.
- Jangan memasukkan raw QR token, password, attachment path, atau data medis ke ekspor umum.
- Kredensial hasil bulk import disajikan sekali, dengan peringatan keamanan dan tanpa disimpan ke audit/log.

## 11. Realtime, notifikasi, dan observabilitas

- Realtime hanya untuk tabel/channel yang memang diperlukan dan harus tetap tunduk pada RLS.
- Jangan broadcast payload medis atau raw PII ke channel publik.
- Gunakan invalidasi React Query yang terarah; jangan menganggap event Realtime sebagai sumber kebenaran transaksi.
- Log server menyimpan correlation id, kode error, latency, function/job name, dan actor id pseudonymous jika perlu; jangan menyimpan raw token, device secret, password, signed URL, atau attachment contents.
- Pantau error rate scan, invalid token, revoked device, cron failures, request approval conflicts, latency RPC, dan kegagalan upload.
- Alert admin untuk job alpa gagal, tidak ada jadwal efektif, dan perangkat scanner sering gagal autentikasi.

## 12. Testing dan kriteria penerimaan

### 12.1 Database dan keamanan
- [ ] RLS test untuk keenam role pada setiap tabel sensitif.
- [ ] Pengguna nonaktif tidak dapat memanggil RPC atau membaca data.
- [ ] User tidak dapat mengubah role sendiri atau role user lain.
- [ ] Kepala Sekolah tidak dapat membaca request, reason, attachment path, signed URL, maupun Storage object.
- [ ] Tidak ada direct DML policy untuk `attendance`, `attendance_events`, `audit_logs`.
- [ ] RPC `SECURITY DEFINER` menolak caller yang tidak berhak dan memiliki execute grants minimum.
- [ ] Device secret dan QR token tidak pernah muncul dalam database plaintext/log/telemetry.
- [ ] FK, unique constraint, dan trigger menolak enrollment/class/year yang tidak konsisten.

### 12.2 Attendance dan concurrency
- [ ] Scan tepat waktu menghasilkan `hadir`; melewati batas grace menghasilkan `terlambat`.
- [ ] Batas waktu diuji sebelum, tepat pada, dan setelah cutoff.
- [ ] Scan di luar window ditolak sesuai keputusan DEC-02.
- [ ] Scan berulang dengan key sama mengembalikan hasil sama; key sama payload berbeda ditolak.
- [ ] Dua scan bersamaan untuk siswa yang sama tidak membuat attendance/event ganda.
- [ ] Check-out tidak dapat terjadi tanpa check-in atau lebih dari sekali.
- [ ] `require_checkout_scan=false` menolak scan kedua dengan `ALREADY_RECORDED`.
- [ ] Piket hanya dapat input hari ini atau mengubah hadir/terlambat hari ini menjadi bolos.
- [ ] Mutasi absensi tanpa reason valid ditolak.

### 12.3 Request, kalender, dan cron
- [ ] Request overlap ditolak walau dua submit berlangsung bersamaan.
- [ ] Double review hanya menghasilkan satu keputusan.
- [ ] Approval tidak menimpa hadir/terlambat/bolos dan menghasilkan `skipped_dates`.
- [ ] Approval mengisi hanya hari belajar efektif dan tidak mengisi hari libur.
- [ ] Cron alpa menghormati cutoff default, jadwal kelas, jadwal khusus, dan kalender.
- [ ] Cron idempotent dan tidak menimpa status yang sudah ada.
- [ ] Kegagalan cron dapat diulang dan terobservasi.

### 12.4 QR, device, dan akun
- [ ] Token QR 32 byte CSPRNG, hanya hash tersimpan, dan raw token hanya sekali.
- [ ] Token revoked, token invalid, siswa nonaktif, enrollment tidak aktif ditolak.
- [ ] Rate limit mencegah brute force token/device.
- [ ] Device revoked atau secret salah ditolak; rotasi secret bekerja.
- [ ] Bulk import memvalidasi duplikasi NIS, format, ukuran, dan partial failure.
- [ ] Tidak ada password awal bersama; kredensial sementara hanya dapat diambil sekali.

### 12.5 UI, ekspor, dan reliability
- [ ] Scanner tidak memproses ulang token yang sama dalam 3 detik pada UI; backend tetap mencegah duplikasi.
- [ ] Offline memblokir scan dan mutasi dengan pesan jelas.
- [ ] Kamera berhenti saat keluar halaman/logout.
- [ ] CSV diuji untuk formula injection, delimiter, quote, newline, Unicode.
- [ ] PDF kartu dan laporan merender logo lokal dan ukuran cetak benar.
- [ ] Semua aksi sensitif memakai ConfirmDialog dan loading state.
- [ ] WCAG AA untuk warna, focus, label, dan pesan status penting.

## 13. Non-functional requirements

| Area | Persyaratan |
|---|---|
| Performance | Target p95 RPC scan < 1.5 detik pada beban normal; dashboard awal < 3 detik pada dataset operasional yang disepakati. |
| Availability | Target awal 99.5% bulanan, mengikuti SLA infrastruktur Supabase/Vercel. |
| Security | Least privilege, RLS, rate limit, secret management, audit, dependency scanning, dan security review sebelum produksi. |
| Reliability | Semua mutasi bisnis atomik/idempotent; retry tidak boleh menggandakan data. |
| Accessibility | WCAG 2.1 AA untuk alur inti. |
| Browser | Versi terbaru Chrome/Edge desktop dan Android Chrome; Safari diuji bila menjadi target operasional. |
| Backup | Backup database terjadwal dan uji restore berkala; RPO/RTO disepakati sebelum produksi. |
| Privacy | Minimasi data, pembatasan akses medis, retensi, dan penghapusan sesuai kebijakan sekolah/regulasi. |

## 14. CI/CD, environment, dan deployment

### 14.1 Environment
- `local`, `staging`, `production` harus terpisah.
- Frontend: `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`.
- Edge secrets: `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, secret scheduler/cron yang dirotasi.
- Dilarang menyimpan secret di Vite `VITE_*` selain public anon key.

### 14.2 Pipeline wajib
1. Install lockfile reproducible.
2. Oxlint.
3. `tsc --noEmit`.
4. Unit test dan component test.
5. Database migration test dari database kosong.
6. RLS/RPC integration tests.
7. Edge Function tests.
8. Build frontend.
9. Deploy staging dan smoke test.
10. Approval manual sebelum production migration/deploy.

### 14.3 Migrasi
- Migrasi immutable setelah diterapkan pada production; perubahan baru memakai migration berikutnya.
- Tidak melakukan reset database production.
- Backup sebelum migration destruktif.
- Generate Supabase types setelah migration berhasil.
- Seed tidak boleh menanam password admin tetap. Bootstrap admin harus menggunakan prosedur aman sekali pakai.

## 15. Roadmap fase implementasi

### Fase 1 — Fondasi dan database
- Inisialisasi stack, lint, TypeScript strict, design tokens, router, Supabase client.
- Implementasi migrasi 0001–0003, integrity constraints, RLS, grants, seed aman.
- Test schema, RLS, FK, dan role escalation.
- **Exit criteria:** database kosong dapat dimigrasikan; seluruh test security dasar lulus.

### Fase 2 — Backend transaksional
- RPC attendance, request, QR, device, dan audit.
- Edge Functions, rate limiting, idempotency, cron alpa.
- Test concurrency, role boundary, schedule, timezone, dan audit atomicity.
- **Exit criteria:** semua kontrak RPC terdokumentasi dan integration test lulus.

### Fase 3 — Auth, AppShell, dan scanner
- Login/activation, route guard, layout 3 zona, OfflineBanner.
- Pairing device, scanner, feedback, kiosk mode, manual entry terbatas.
- **Exit criteria:** scan end-to-end aman pada staging; offline dan unauthorized tests lulus.

### Fase 4 — Master data, QR, jadwal, dan admin
- Siswa, kelas, enrollment, tahun pelajaran, CSV import, QR card, devices, users, schedule, calendar.
- **Exit criteria:** import/QR/device lifecycle teruji dan histori tetap utuh.

### Fase 5 — Dashboard, requests, reports, portal
- Dashboard realtime, pengajuan/review, signed URL, analitik, CSV/PDF, portal siswa.
- **Exit criteria:** role privacy, medical privacy, export security, dan acceptance tests lulus.

### Fase 6 — Hardening dan go-live
- Load test, penetration/security review, backup restore drill, observability, alert, runbook, training operator.
- **Exit criteria:** seluruh blocker keamanan ditutup; RPO/RTO, retensi, dan keputusan terbuka disahkan.

## 16. Risiko dan mitigasi

| Risiko | Dampak | Mitigasi |
|---|---|---|
| Credential/QR secret bocor | Pemalsuan scan/akses | Hash secret, rotasi, rate limit, revoke, tanpa logging raw secret. |
| RLS salah konfigurasi | Kebocoran data antar-role | Automated RLS matrix tests dan deny-by-default. |
| Race condition | Attendance/request ganda | Transaction locks, unique constraints, idempotency. |
| Salah timezone/cutoff | Status kehadiran salah | Semua waktu dihitung server; boundary tests WIB. |
| Perubahan kelas mengubah histori | Laporan historis tidak akurat | Snapshot class/year dan FK restrict. |
| Lampiran medis bocor | Pelanggaran privasi | Bucket privat, signed URL pendek, role deny, audit akses. |
| Cron tidak berjalan | Siswa tidak ditandai alpa | Run log, alert, retry idempotent, rekonsiliasi manual. |
| CSV injection | Eksekusi formula saat dibuka | Sanitasi karakter berbahaya dan test file nyata. |
| Akun siswa tidak dapat diaktifkan | Portal tidak dapat digunakan | Keputusan Auth alias/aktivasi disahkan sebelum fase 3. |

## 17. Definisi selesai (Definition of Done)

Fitur hanya boleh dinyatakan selesai jika:
1. Implementasi sesuai kontrak PRD dan migration.
2. Otorisasi ditegakkan server-side dan diuji untuk role yang diizinkan maupun ditolak.
3. Input divalidasi di client dan server.
4. Mutasi atomik, idempotent, dan menghasilkan audit/event yang diwajibkan.
5. Loading, empty, error, offline, dan success state tersedia.
6. Tidak ada secret/PII sensitif di log atau response yang tidak berwenang.
7. Unit/integration/e2e tests relevan lulus.
8. Oxlint, TypeScript strict, dan production build lulus.
9. Dokumentasi kontrak dan keputusan teknis diperbarui.
10. Tidak ada placeholder, `TODO`, atau implementasi palsu.

---

## Lampiran A — Perubahan utama dari v1.1

1. Memisahkan spesifikasi produk dari SQL mentah; SQL menjadi artefak migrasi yang mengikuti kontrak PRD.
2. Menambahkan keputusan terbuka eksplisit untuk sesi harian, scan di luar window, retrospektif, identitas Auth siswa, notifikasi, dan single-school tenancy.
3. Memperjelas RLS, grants, `SECURITY DEFINER`, least privilege, dan privasi kolom medis.
4. Mengganti plaintext device code dengan hash secret dan lifecycle pairing.
5. Menambahkan idempotency, concurrency locking, atomic audit, dan aturan race condition.
6. Memperbaiki konsistensi enrollment/class/year dan perilaku delete/soft delete.
7. Memperjelas alur scan check-in/check-out, cutoff, grace period, jadwal khusus, dan cron alpa.
8. Memperketat upload Storage, signed URL, logging, CSV injection, serta kredensial akun siswa.
9. Menambahkan non-functional requirements, CI/CD, backup/restore, observability, risiko, fase hardening, dan Definition of Done.

## Lampiran B — Artefak teknis yang harus dihasilkan per fase

- Migration SQL berurutan sesuai §5.3 dan §6–§7.
- `database.types.ts` hasil generate, bukan ditulis manual.
- Dokumen kontrak RPC dan error code.
- RLS matrix test dan RPC authorization test.
- Edge Function tests dan cron runbook.
- CSV import template dan spesifikasi validasi.
- CSV/PDF export tests.
- Deployment, backup/restore, incident, dan operational runbook.
