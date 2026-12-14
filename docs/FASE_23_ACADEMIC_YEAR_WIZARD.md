# Presisi7: Wizard tahun ajaran baru

Status per 14 Desember 2026.

## Tujuan

Memindahkan kelas dan siswa ke periode berikutnya tanpa membuat ulang satu per satu, dengan satu transaksi database.

## Cara pakai

Buka **Tahun ajaran** lalu klik **Siapkan tahun baru** (hanya Admin).

1. Pilih **tahun ajaran sumber**, default tahun yang sedang aktif.
2. Pilih cara:
   - **Lanjutkan kelas**: kelas dan tingkat tetap, misalnya Ganjil ke Genap.
   - **Naik kelas**: tingkat naik satu. Kelas tingkat 12 ditandai lulus dan tidak didaftarkan.
   - **Hanya tahun ajaran**: buat periode kosong.
3. Pilih **tahun ajaran tujuan**:
   - **Buat tahun ajaran baru**, isi nama dan tanggal.
   - **Gunakan tahun yang sudah ada**, misalnya Genap yang sudah dibuat tetapi masih kosong.
4. Periksa pratinjau: kelas sumber, jumlah siswa, kelas tujuan, dan tingkat.
5. Opsional: aktifkan tahun ajaran setelah selesai.
6. Klik **Siapkan tahun ajaran**.

## Yang dilakukan database

`rpc_prepare_academic_year` dalam satu transaksi:

1. Membuat tahun ajaran baru atau memakai tahun tujuan yang masih kosong.
2. Menutup semua enrollment sumber dengan `is_active = false` dan `effective_to = tanggal selesai tahun sumber`.
3. Membuat kelas tujuan:
   - mode continue: nama, tingkat, dan wali kelas sama;
   - mode promote: tingkat +1, awalan Romawi pada nama kelas disesuaikan (`X` → `XI`, `XI` → `XII`), wali kelas dipertahankan;
   - kelas tingkat 12 pada mode promote dilewati dan siswanya dicatat sebagai lulus.
4. Mendaftarkan siswa aktif dari kelas sumber ke kelas tujuan dengan `effective_from = tanggal mulai tahun tujuan`.
5. Opsional mengaktifkan tahun tujuan dan menonaktifkan tahun lain.
6. Menulis audit `academic_year.prepare`.

Jika ada satu kegagalan, seluruh proses dibatalkan. Idempotency key mencegah proses ganda.

## RPC

| RPC | Akses | Fungsi |
| --- | --- | --- |
| `rpc_academic_year_transition_preview(uuid, text)` | admin | Pratinjau kelas sumber dan saran kelas tujuan untuk mode `continue` atau `promote`. |
| `rpc_prepare_academic_year(...)` | admin | Membuat/memakai tahun tujuan, menyalin kelas, memindahkan siswa, menutup enrollment lama, dan audit. |

`p_target_year_id` opsional. Jika diisi, nama dan tanggal diambil dari tahun tersebut dan tahun harus belum memiliki kelas.

## Catatan

- Jadwal dan kalender sekolah **tidak** ikut disalin. Susun jadwal dan kalender periode baru setelah wizard.
- Riwayat kelas dan presensi tahun lama tetap utuh karena enrollment ditutup dengan tanggal akhir, bukan dihapus.
- Siswa nonaktif tidak didaftarkan ke tahun baru.
- Nama kelas hasil naik tingkat dapat diedit lagi melalui menu Kelas.

## Verifikasi

- `supabase/tests/database/academic_year_wizard_smoke.sql`: pratinjau naik kelas menghasilkan `XI Uji`, wizard memakai tahun tujuan kosong, memindahkan siswa, menutup enrollment sumber, dan menolak pengulangan yang menggandakan kelas.
- Browser: dialog wizard memuat pratinjau 1 kelas/11 siswa, otomatis memilih Genap yang sudah ada, mode naik kelas menampilkan `XI Uji Coba`, tanpa overflow pada 375 px dan tanpa error console.
- Typecheck, lint, unit test, dan build lulus.
