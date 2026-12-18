# Presisi7 — Kontrak RPC Fase 2

Semua RPC memakai `SECURITY DEFINER` dengan `search_path` eksplisit, memeriksa
`auth.uid()` dan role aktif, serta hanya dapat dipanggil role `authenticated`
(kecuali job alpa yang hanya untuk `service_role`). Tidak ada grant DML langsung
untuk tabel transaksional.

## Bentuk respons

```json
{
  "success": true,
  "code": "ATTENDANCE_RECORDED",
  "message": "Kehadiran masuk berhasil dicatat.",
  "data": {},
  "correlation_id": "uuid"
}
```

Kegagalan bisnis mengembalikan `success: false` tanpa melempar error database dan
tidak membocorkan token, secret, atau keberadaan siswa di luar wewenang pemanggil.

## Daftar RPC

| RPC | Pemanggil | Fungsi |
|---|---|---|
| `rpc_bootstrap_admin(p_full_name text)` | `authenticated` saat belum ada profil | Membuat admin pertama. Ditolak jika `profiles` sudah berisi data. |
| `rpc_scan_qr_attendance(p_raw_token text, p_device_id uuid, p_device_secret text, p_mode text, p_idempotency_key uuid)` | admin, TU, piket | Check-in/check-out QR dalam satu transaksi. Menerima UUID token (kartu baru/cetak ulang) atau 64 hex (kartu lama). Mode `auto`, `check_in`, `check_out`. |
| `rpc_manual_or_correct_attendance(p_student_id uuid, p_attendance_date date, p_status text, p_reason text, p_check_in_at timestamptz, p_check_out_at timestamptz, p_idempotency_key uuid)` | admin, TU, piket terbatas | Input manual dan koreksi dengan audit. Piket hanya hari ini dan hanya hadir/terlambat → bolos. |
| `rpc_submit_attendance_request(p_student_id uuid, p_request_type text, p_start_date date, p_end_date date, p_reason text, p_attachment_path text, p_idempotency_key uuid)` | siswa (diri sendiri), wali kelas (kelas binaan), admin, TU | Membuat pengajuan izin/sakit. Izin maksimal 1 hari. Sakit mengikuti rentang surat/rekomendasi dokter, tanpa batas hari tetap, dan harus di dalam tahun ajaran aktif. Lampiran opsional. |
| `rpc_verify_attendance_request(p_request_id uuid, p_notes text, p_idempotency_key uuid)` | wali kelas (kelas binaan), admin, TU | Verifikasi tahap pertama. Tidak mengubah kehadiran. Pengajuan diteruskan ke TU/Admin. |
| `rpc_review_attendance_request(p_request_id uuid, p_decision text, p_review_notes text, p_idempotency_key uuid)` | admin, TU; wali kelas hanya untuk menolak | Keputusan akhir setelah verifikasi. Approve wajib sudah diverifikasi. Approve mengisi hari belajar efektif dan melewati status yang sudah tercatat. |
| `rpc_issue_qr_token(p_student_id uuid, p_idempotency_key uuid)` | admin, TU | Menerbitkan token 32 byte CSPRNG; hanya hash yang disimpan. Kartu dicetak memakai ID token agar dapat dicetak ulang. |
| `rpc_bulk_revoke_qr_tokens(p_token_ids uuid[], p_reason text, p_idempotency_key uuid)` | admin, TU | Cabut maksimal 500 kartu dalam satu transaksi, audit per token. |
| `rpc_qr_summary(p_class_id uuid, p_search text)` | admin, TU | Hitung total, kartu aktif, dan siswa tanpa kartu sesuai filter. |
| `rpc_bulk_issue_qr_tokens(p_student_ids uuid[], p_mode text, p_idempotency_key uuid)` | admin, TU | Batch `missing_only`/`reissue_all`, maksimal 1000 siswa. |
| `rpc_revoke_qr_token(p_token_id uuid, p_reason text, p_idempotency_key uuid)` | admin, TU | Mencabut token dengan alasan wajib. |
| `rpc_create_device_pairing(p_name text, p_location text, p_ttl_minutes integer, p_idempotency_key uuid)` | admin | Membuat kode pairing sekali pakai (5–60 menit). |
| `rpc_redeem_device_pairing(p_pairing_code text, p_idempotency_key uuid)` | admin, TU, piket | Menukar kode pairing dengan device secret yang hanya tampil sekali. |
| `rpc_revoke_device(p_device_id uuid, p_reason text, p_idempotency_key uuid)` | admin | Mencabut perangkat. |
| `rpc_rotate_device_secret(p_device_id uuid, p_idempotency_key uuid)` | admin | Merotasi secret perangkat; secret baru hanya tampil sekali. |
| `rpc_list_devices(p_include_revoked boolean)` | admin, TU | Metadata perangkat tanpa `device_secret_hash`. |
| `rpc_list_qr_tokens(p_student_id uuid, p_status text, p_limit integer, p_offset integer)` | admin, TU | Metadata token tanpa hash; filter `all`/`active`/`revoked`. |
| `rpc_list_student_qr_status(p_class_id uuid, p_search text, p_limit integer, p_offset integer)` | admin, TU | Daftar siswa dengan status token aktif, termasuk yang belum punya token. |
| `rpc_mark_daily_alpa(p_run_id uuid default, p_now timestamptz default null)` | `service_role` | Job alpa idempotent; cutoff `check_out_end` jadwal efektif, fallback `max(default_alpa_cutoff_time, check_in_end)`. `p_now` hanya untuk pengujian database. |
| `rpc_school_attendance_summary(p_start_date date, p_end_date date, p_class_id uuid)` | admin, TU, kepala sekolah, wali kelas | Agregat jumlah per tanggal/kelas/status tanpa identitas siswa. |
| `rpc_list_audit_logs(p_start_date date, p_end_date date, p_action text, p_actor_id uuid, p_limit integer, p_offset integer)` | admin, TU | Admin melihat semua; TU hanya aksi attendance, request, dan QR. |
| `rpc_save_academic_year(p_name text, p_start_date date, p_end_date date, p_activate boolean, p_idempotency_key uuid)` | admin | Membuat tahun ajaran, validasi rentang, dan mencegah overlap. |
| `rpc_activate_academic_year(p_academic_year_id uuid, p_idempotency_key uuid)` | admin | Menetapkan satu tahun ajaran aktif. |
| `rpc_create_class(p_academic_year_id uuid, p_name text, p_grade_level integer, p_homeroom_teacher_id uuid, p_idempotency_key uuid)` | admin, TU | Membuat kelas dan memvalidasi wali kelas. |
| `rpc_create_student(p_nis text, p_full_name text, p_gender text, p_nisn text, p_class_id uuid, p_academic_year_id uuid, p_idempotency_key uuid)` | admin, TU | Membuat siswa dan enrollment awal tanpa akun Auth. |
| `rpc_update_student(p_student_id uuid, p_nis text, p_full_name text, p_gender text, p_nisn text, p_class_id uuid, p_academic_year_id uuid, p_idempotency_key uuid)` | admin, TU | Edit identitas dan pindah kelas; enrollment lama ditutup dan yang baru dibuka efektif hari ini. |
| `rpc_set_student_active(p_student_id uuid, p_is_active boolean, p_reason text, p_idempotency_key uuid)` | admin, TU | Aktivasi/nonaktivasi siswa; nonaktif menutup enrollment aktif. |
| `rpc_list_staff(p_roles app_role[])` | admin, TU | Picker staf aktif tanpa membuka kolom role di tabel. |
| `rpc_deactivate_wali_kelas(p_profile_id uuid, p_reason text, p_idempotency_key uuid)` | admin | Soft delete wali, melepas kelas, menyimpan audit. |
| `rpc_delete_class(p_class_id uuid, p_reason text, p_idempotency_key uuid)` | admin, TU | Hapus kelas beserta riwayat kehadiran, jadwal, kalender khusus, dan pendaftaran siswa di kelas itu. Data siswa tetap disimpan. Gunakan `rpc_class_delete_impact` untuk pratinjau dampak. |
| `rpc_attendance_delete_impact(p_start_date date, p_end_date date, p_class_id uuid default null)` | admin | Pratinjau dampak hapus data kehadiran: jumlah catatan, event, siswa, kelas, dan rincian status pada rentang tanggal; bila `p_class_id` diisi hanya kelas tersebut. |
| `rpc_delete_attendance_range(p_start_date date, p_end_date date, p_reason text, p_confirmation text, p_idempotency_key uuid, p_class_id uuid default null)` | admin | Hapus catatan kehadiran dan riwayat scan pada rentang tanggal; bila `p_class_id` diisi hanya kelas tersebut, tanpa itu semua kelas. Wajib konfirmasi `HAPUS DATA KEHADIRAN`, tercatat di audit `attendance.delete_range`. |
| `rpc_request_delete_impact(p_start_date date, p_end_date date, p_status text default 'all', p_request_type text default 'all', p_class_id uuid default null)` | admin | Pratinjau dampak hapus riwayat pengajuan: jumlah pengajuan, lampiran, siswa, pengajuan pending, rincian jenis, dan status pada rentang tanggal yang bersinggungan, dengan filter status/jenis/kelas opsional. |
| `rpc_delete_attendance_requests_range(p_start_date date, p_end_date date, p_reason text, p_confirmation text, p_idempotency_key uuid, p_status text default 'all', p_request_type text default 'all', p_class_id uuid default null)` | admin | Hapus pengajuan izin/sakit yang rentang tanggalnya bersinggungan dengan rentang aktif dan cocok dengan filter status/jenis/kelas, lepaskan tautan kehadiran, dan kembalikan `attachment_paths` untuk pembersihan Storage. Wajib konfirmasi `HAPUS DATA PENGAJUAN`, tercatat di audit `attendance_request.delete_range`. |
| `rpc_academic_year_transition_preview(p_source_year_id uuid, p_mode text)` | admin | Pratinjau kelas sumber dan saran kelas tujuan untuk mode `continue`/`promote`. |
| `rpc_prepare_academic_year(p_name, p_start_date, p_end_date, p_source_year_id, p_mode, p_activate, p_class_map, p_target_year_id, p_idempotency_key)` | admin | Membuat atau memakai tahun tujuan, menyalin atau menaikkan kelas, memindahkan siswa, menutup enrollment lama, dan audit dalam satu transaksi. |
| `rpc_delete_students(p_student_ids uuid[], p_reason text, p_idempotency_key uuid)` | admin, TU | Hapus siswa massal, melewati siswa yang punya riwayat/QR. |
| `rpc_import_students(p_rows jsonb, p_class_id uuid, p_academic_year_id uuid, p_idempotency_key uuid)` | admin, TU | Impor 1-500 baris siswa dengan laporan sukses/gagal per baris. |
| `rpc_save_schedule(p_class_id uuid, p_day_of_week integer, jam masuk, jam tepat waktu, toleransi, jam akhir masuk, jam mulai pulang, jam akhir pulang, p_is_active boolean, p_idempotency_key uuid)` | admin, TU | Simpan atau nonaktifkan jadwal kelas per hari. |
| `rpc_save_default_schedule(...)` | admin, TU | Entry point jadwal default sekolah saat tidak ada kelas dipilih. |
| `rpc_generate_weekend_holidays(p_academic_year_id uuid, p_include_saturday boolean, p_include_sunday boolean, p_idempotency_key uuid)` | admin, TU | Membuat libur Sabtu/Minggu untuk tahun ajaran, melewati tanggal yang sudah ada. |
| `rpc_remove_weekend_holidays(p_academic_year_id uuid, p_idempotency_key uuid)` | admin, TU | Menghapus entri libur akhir pekan dalam tahun ajaran. |
| `rpc_save_holiday(p_start_date date, p_end_date date, p_day_type text, p_description text, p_idempotency_key uuid)` | admin, TU | Menambah libur atau hari tanpa KBM untuk satu tanggal atau rentang. |
| `rpc_delete_calendar_entry(p_calendar_id uuid, p_reason text, p_idempotency_key uuid)` | admin, TU | Menghapus entri libur/no_school dari kalender. |
| `rpc_bootstrap_admin` | lihat atas | Bootstrap satu kali. |

## Kode error

Minimum yang dipakai: `UNAUTHENTICATED`, `FORBIDDEN`, `VALIDATION_ERROR`,
`NOT_FOUND`, `CONFLICT`, `IDEMPOTENCY_CONFLICT`, `ALREADY_RECORDED`,
`OUTSIDE_CHECKIN_WINDOW`, `OUTSIDE_CHECKOUT_WINDOW`, `ERR_HOLIDAY`,
`ERR_UNAUTHORIZED_DEVICE`, `INVALID_QR_TOKEN`, `TOKEN_REVOKED`,
`STUDENT_INACTIVE`, `INTERNAL_ERROR`.

Tambahan operasional: `RATE_LIMITED`, `CHECKIN_REQUIRED`, `CONFIG_ERROR`,
`INVALID_PAIRING_CODE`, `ALPA_JOB_COMPLETED`, `ALPA_JOB_SKIPPED`,
`ALPA_JOB_ALREADY_RUNNING`.

## Idempotency dan konkurensi

- Semua mutasi memakai `p_idempotency_key` dan fingerprint SHA-256 dari payload.
  Key yang sama dengan payload sama mengembalikan respons sebelumnya dengan
  `data.replayed = true`; payload berbeda menghasilkan `IDEMPOTENCY_CONFLICT`.
- Raw token QR, device secret, dan pairing code tidak pernah disimpan di tabel
  idempotency. Replay hanya mengembalikan metadata, bukan secret.
- Scan memakai advisory lock per `(student_id, tanggal WIB)`, unique
  `(student_id, attendance_date)`, dan unique `attendance_events.idempotency_key`.
- Pengajuan memakai exclusion constraint `attendance_requests_no_overlap` untuk
  rentang `pending`/`approved`, sehingga dua submit bersamaan tetap ditolak.
- Approve memakai `SELECT ... FOR UPDATE` pada request dan advisory lock per
  `(student_id, tanggal)` sebelum menyentuh attendance.
- Job alpa memakai run id unik, transaksi tunggal, dan insert `on conflict do
  nothing`; run ulang tidak menggandakan data.

## Timezone dan jadwal

- Semua timestamp disimpan `timestamptz`; tanggal/jam bisnis diturunkan dari
  `clock_timestamp()` dengan `Asia/Jakarta`.
- Urutan jadwal: `school_calendar.special_schedule` → jadwal kelas → jadwal
  default sekolah. Tidak ada jadwal menghasilkan `CONFIG_ERROR`, bukan fallback
  diam-diam.
- Status check-in: `hadir` sampai `on_time_until + late_grace_minutes`,
  selebihnya `terlambat` sampai `check_in_end`.
- `holiday`/`no_school` menolak scan dan tidak menghasilkan alpa.

## Grant dan RLS

- `anon` tidak memiliki akses ke RPC atau tabel.
- `authenticated` hanya mendapat `SELECT` sesuai policy dan `EXECUTE` RPC publik.
- `presisi7_private` tidak diekspos ke Data API; helper, idempotency, rate limit,
  pairing, dan job run berada di sana.
- `attendance`, `attendance_events`, `audit_logs`, `qr_tokens`, dan `devices`
  tidak memiliki grant DML langsung.
- Kepala sekolah hanya memakai `rpc_school_attendance_summary` (agregat), bukan
  tabel `attendance`/`attendance_requests`.

## Edge Functions dan Storage

- `scan-qr`: boundary HTTP untuk scan, validasi payload, dan meneruskan sesi
  pengguna ke RPC. Idempotency key wajib.
- `admin-create-user`: hanya admin, membuat akun staf dan profil, mengembalikan
  password sementara sekali. Audit ditulis sebelum respons. Dipakai juga oleh
  impor wali kelas per baris.
- `mark-daily-alpa`: hanya menerima `x-cron-secret`, memanggil RPC job dengan
  service role. `verify_jwt` dimatikan khusus fungsi ini.
- Bucket `leave-attachments` privat (2 MiB, JPEG/PNG/PDF) dengan objek di bawah
  folder `auth.uid()`. Bucket `school-assets` publik untuk baca dan hanya admin
  yang dapat menulis.
- Kepala sekolah tidak memiliki policy baca pada `leave-attachments`.

## Yang belum termasuk fase ini

- `admin-bulk-create-students` dengan preview CSV dan file kredensial sekali
  unduh. Ditunda ke Fase 4 bersama UI master data.
- Scheduler eksternal yang memanggil `mark-daily-alpa` dan runbook alert-nya.
- Review threat model formal dan penetration test sebelum production.
