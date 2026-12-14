# Presisi7 — Fase 3 Progress

Status per 10 Desember 2026. Fokus fase ini: modul izin/sakit dan laporan kehadiran, plus operasional scheduler.

## Migrasi

| Migrasi | Isi | Status |
| --- | --- | --- |
| `0026_rpc_requests_and_reports.sql` | `rpc_list_attendance_requests`, `rpc_attendance_student_recap`, index inbox | applied |
| `0027_rpc_daily_monthly_reports.sql` | `rpc_attendance_daily_report`, `rpc_attendance_monthly_report` (matriks hari 1..N) | applied |
| `0036_student_request_today_only.sql` | Validasi pengajuan mandiri siswa hanya untuk tanggal hari ini | applied |
| `0037_request_review_and_filters.sql` | Persetujuan menimpa hadir pada jam sekolah; filter kelas dan tanggal pengajuan admin | applied |

Tidak ada migrasi lama yang diubah. `supabase db push --dry-run` bersih sampai `0026`.

## Modul yang selesai

### Dashboard (`/dashboard`)

- Rekap status kehadiran hari ini dan kartu pengajuan menunggu review untuk admin/TU.
- Grafik tren kehadiran 7, 14, atau 30 hari terakhir dengan garis persentase harian, rata-rata tertimbang, jumlah hari tercatat, dan jumlah alpa. Persentase mengikuti formula sekolah (`hadir_plus_terlambat` atau `hadir` saja).
- Data tren diambil dari `rpc_school_attendance_summary`, sehingga scoping role tetap berlaku: wali kelas hanya melihat kelas binaannya, kepala sekolah melihat agregat, dan siswa tidak menerima data agregat.
- Grafik responsif tanpa overflow horizontal, toggle rentang dapat dioperasikan keyboard, dan tooltip menampilkan rincian hadir efektif, alpa, serta bolos per tanggal.

### Izin & sakit (`/pengajuan`)

- Daftar pengajuan dengan tab status (menunggu/disetujui/ditolak/semua), filter jenis, pencarian nama/NIS, pagination.
- Pengajuan baru oleh admin/TU/wali kelas/siswa: pilih siswa, jenis, rentang tanggal, alasan ≥5 karakter, lampiran opsional (JPG/PNG/PDF ≤2 MB) ke bucket privat `leave-attachments`. Pengajuan mandiri siswa dikunci ke tanggal hari ini menurut zona Asia/Jakarta; tanggal sebelum atau sesudah hari ini ditolak server. Admin/TU/wali kelas tetap dapat memakai rentang tanggal untuk pengajuan retrospektif.
- Review admin/TU: setujui (menulis kehadiran `izin`/`sakit`, melewati tanggal yang sudah tercatat) atau tolak dengan catatan. Jika siswa sudah tercatat `hadir` atau `terlambat` dan pengajuan dibuat pada jam sekolah yang sama (antara jam masuk dan jam pulang), persetujuan menimpa status menjadi `izin`/`sakit` dan menghapus jam masuk/pulang.
- Admin memiliki filter tambahan pada riwayat pengajuan: kelas, tanggal mulai, dan tanggal selesai. Rentang tanggal memakai irisan tanggal pengajuan dan maksimal 366 hari.
- Lampiran dibuka lewat signed URL 10 menit; path hanya dikirim ke admin/TU.
- NIS dimasking untuk role di luar admin/TU.
- Kartu ringkasan pengajuan menunggu review di dashboard admin/TU.

### Laporan (`/laporan`)

- Tiga tab: **Harian**, **Bulanan**, dan **Rentang tanggal**.
- Harian: pilih tanggal, filter kelas, cari siswa; KPI per status + jumlah "belum dicatat"; tabel menampilkan status, jam masuk/keluar, dan catatan.
- Bulanan: pilih bulan, filter kelas, cari siswa; matriks siswa × tanggal 1..N (jumlah hari menyesuaikan bulan), penanda akhir pekan/libur, total per status, total catatan, dan persentase kehadiran. Hari efektif dihitung otomatis.
- Ekspor **.xlsx** dan **PDF** khusus harian dan bulanan. Judul dan nama sekolah tetap di posisi atas (rata tengah), baris identitas (kelas, tanggal/bulan, hari efektif) rata kiri, lalu tabel siswa dengan kolom nama siswa rata kiri. Daftar keterangan status (hadir, terlambat, izin, sakit, alpa, bolos, belum dicatat, libur) diletakkan di bawah tabel, rata kiri.
- Hari libur sekolah ditandai merah pada kolom tanggal (bulanan) atau kolom status (harian) beserta keterangan "Libur"; akhir pekan ditandai abu-abu. Penanda yang sama dipakai di tampilan matriks, file .xlsx, dan PDF.
- File .xlsx langsung siap cetak: kertas A4 landscape, skala "fit to width" (1 halaman untuk harian, 2 halaman untuk matriks bulanan), margin 0,4", footer nomor halaman, serta baris judul/header dan kolom identitas (No, NIS, Nama, Kelas) otomatis berulang di setiap halaman cetak.
- PDF dibuat dengan `jsPDF` + `jspdf-autotable` (dimuat dinamis): harian 1 halaman A4 landscape; bulanan dipecah 2 halaman (tanggal 1–16 dan 17–31, halaman kedua memuat rekap), kolom identitas dan header berulang, footer nama sekolah + "Halaman X dari Y". Lebar kolom tanggal dihitung otomatis agar mengisi lebar halaman (termasuk halaman 2 yang memuat rekap), sehingga angka tanggal dan nilai persentase tidak terpotong.
- Rentang tanggal: KPI, rekap per kelas, dan rekap per siswa (menu lama tetap tersedia).
- Wali kelas hanya melihat kelas binaan; siswa (nanti di portal) hanya barisnya sendiri.

### Operasional

- `.github/workflows/alpa-scheduler.yml` memanggil `mark-daily-alpa` tiap 15 menit.
- `public/_redirects` untuk SPA di Cloudflare Pages.
- Runbook lengkap di `docs/OPERASIONAL.md`.

## Verifikasi

- `npm run typecheck`, `npm run lint`, `npm run test`, `npm run build` — semua lulus.
- Smoke test SQL `supabase/tests/database/requests_reports_smoke.sql` — PASS (scoping role, masking NIS, hitungan rekap, validasi rentang, larangan lintas kelas).
- Smoke test SQL `supabase/tests/database/daily_monthly_reports_smoke.sql` — PASS (siswa tanpa catatan tetap tampil, status null, jumlah hari Februari 28/29, pemetaan status per tanggal, masking NIS, scoping wali/siswa, validasi input).
- Uji browser (Playwright, Chrome): tab Harian menampilkan 11 siswa + status, tab Bulanan menampilkan 31 kolom tanggal, ekspor harian `presensi-harian-YYYY-MM-DD.xlsx`/`.pdf` dan bulanan `presensi-bulanan-YYYY-MM.xlsx`/`.pdf` terunduh dan valid (PDF dibuka sebagai `%PDF`, 1 halaman harian dan 2 halaman bulanan); XML di dalam .xlsx memuat alignment tengah, font tebal judul/header, isian header, merge baris judul/keterangan, dan pengaturan cetak; penanda libur merah terverifikasi pada kolom tanggal hasil ekspor; 0 console error, 0 response gagal.
- Uji browser dashboard: grafik tren tampil dengan data nyata, toggle 7/14/30 hari mengubah judul dan status `aria-pressed`, tooltip menampilkan rincian tanggal, lebar halaman tidak meluap di desktop (1280 px) maupun mobile (390 px), 0 console error.
- Unit test `trend.test.ts` lulus untuk agregasi status per tanggal, hari tanpa catatan, formula `hadir_plus_terlambat` vs `hadir_only`, dan rata-rata tertimbang.
- Uji browser: dialog pengajuan siswa tidak memiliki input tanggal, menampilkan tanggal hari ini, dan pengajuan berhasil dibuat. Dialog pengajuan staf tetap memiliki input tanggal mulai dan selesai.
- Uji RPC: pengajuan siswa untuk kemarin, besok, atau rentang yang melewati hari ini ditolak dengan pesan **Pengajuan siswa hanya dapat dibuat untuk tanggal hari ini (10-12-2026)**.
- Uji RPC: siswa dengan status `hadir` dan pengajuan dibuat pada jam sekolah berhasil diubah menjadi `izin` saat disetujui; pengajuan yang dibuat di luar jam sekolah tetap dilewati dan status `hadir` tidak berubah.
- Uji browser: filter kelas dan rentang tanggal pengajuan hanya tampil untuk Admin, memfilter daftar dengan benar, dan tombol **Reset filter** mengembalikan seluruh riwayat.
- Uji browser: login Admin masuk ke `/dashboard`, login siswa masuk ke `/portal`, dan pergantian akun Admin ke siswa lalu kembali ke Admin tidak menyisakan menu atau data akun sebelumnya.
- Seluruh data pengajuan lama dihapus sebelum perubahan review dan filter diterapkan; tabel `attendance_requests` kembali kosong.
- Fixture uji (pengajuan, attendance, audit, idempotency) sudah dibersihkan; data operasional tidak berubah.

## Catatan implementasi

- `rpc_list_attendance_requests` mengurutkan pengajuan `pending` lebih dulu, lalu `created_at desc`.
- `rpc_attendance_student_recap` menghitung persentase dari `hadir` (+ `terlambat` bila formula `hadir_plus_terlambat`) dibagi total catatan pada rentang.
- Semua panggilan RPC memakai objek opsional (`...(nil ? { p_x: nil } : {})`) agar tidak melanggar `exactOptionalPropertyTypes`.
- Daftar siswa untuk form pengajuan diambil dari enrollment aktif tahun ajaran aktif (bukan join `academic_years!inner` yang membuat PostgREST gagal).
- `rpc_attendance_daily_report` memakai enrollment efektif pada tanggal laporan, sehingga siswa tanpa catatan tetap muncul dengan `status = null` ("belum dicatat").
- `rpc_attendance_monthly_report` mengembalikan `statuses` berkunci nomor hari (`"1"`..`"31"`), `day_types` untuk penanda libur, dan persentase yang mengikuti formula sekolah.
- Ekspor memakai `xlsx-js-style` (`bookType: "xlsx"`, `cellStyles: true`) agar judul, header, border, dan perataan tengah tertulis ke file; modul diimpor dinamis agar tidak membebani bundle awal. Setelah workbook dibuat, paket xlsx dipatch langsung (CFB) untuk menyisipkan pengaturan cetak (`sheetPr/pageSetUpPr fitToPage`, `printOptions`, `pageMargins`, `pageSetup`, `headerFooter`) dan `_xlnm.Print_Titles`, karena SheetJS versi ini belum menulis pengaturan halaman. Tabel rekap "Rentang tanggal" juga diratakan tengah, dengan kolom nama siswa tetap rata kiri.
- Ekspor PDF juga dimuat dinamis (`import("jspdf")`, `import("jspdf-autotable")`) sehingga tidak menambah bundle awal. Bulan libur dihitung dari `day_types`; tanggal libur sekolah diwarnai merah, akhir pekan abu-abu, dan keduanya memakai kode "L" dengan keterangan di bawah tabel.

## Sisa pekerjaan

1. ~~Notifikasi (email/WA) untuk pengajuan baru dan alpa yang terbentuk.~~ Selesai sebagai notifikasi in-app (migrasi `0039`/`0040`); email/WA tidak dipakai sesuai keputusan produk.
2. ~~Optimasi bundle: lazy-load route berat.~~ Selesai pada FASE 11.
3. ~~Manual: aktifkan leaked password protection, ganti password admin sementara, deploy Cloudflare Pages + set Site URL/Redirect URLs.~~ Selesai: Cloudflare Pages aktif, Site URL/Redirect URLs diatur, password admin diganti, dan penggantian password wajib diterapkan pada FASE 16. Leaked Password Protection native tidak dipakai; aplikasi memakai minimum 8 karakter + blocklist. Pemeriksaan nama dan HIBP dihapus pada 14 Desember 2026.
