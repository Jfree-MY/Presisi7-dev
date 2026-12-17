# Presisi7: Blok tanda tangan laporan

Status per 16 Desember 2026.

## Fitur

Ekspor **Excel (.xlsx)** dan **PDF** pada tab Laporan Harian, Bulanan, dan Rentang tanggal kini diakhiri blok tanda tangan resmi berupa tabel tiga kolom tanpa garis dan tanpa warna, dengan teks rata kiri:

- Kiri atas: **Wakil Kepala Bidang Kesiswaan,**
- Kanan atas: tempat dan tanggal laporan diterbitkan, di bawahnya **Staf TU/Petugas Kesiswaan,**
- Tengah bawah: **Mengetahui,** lalu **Kepala Sekolah**

Nama dan NIP diambil dari **Pengaturan > Tanda tangan laporan**, ditampilkan tanpa tanda kurung dan nama bergaris bawah. Tanggal yang tercetak adalah tanggal unduhan (zona Asia/Jakarta), bukan tanggal laporan. Tempat diisi terpisah, sehingga hasilnya berbentuk `Pandeglang, 16 Desember 2026`.

## Pengaturan

Halaman **Pengaturan** (khusus Admin) menambah bagian **Tanda tangan laporan** dengan kolom:

| Kolom | Batas |
| --- | --- |
| Tempat penerbitan laporan | 120 karakter |
| Nama Staf TU/Petugas Kesiswaan | 120 karakter |
| NIP Staf TU/Petugas Kesiswaan | 40 karakter |
| Nama Wakil Kepala Bidang Kesiswaan | 120 karakter |
| NIP Wakil Kepala Bidang Kesiswaan | 40 karakter |
| Nama Kepala Sekolah | 120 karakter |
| NIP Kepala Sekolah | 40 karakter |

Semua kolom boleh kosong. Nilai disimpan lewat `rpc_save_school_settings` yang sama dengan pengaturan lain, sehingga versi kebijakan naik dan perubahan tercatat di audit `school_settings.update`.

## Tampilan unduhan

### Excel

- Isi dan format mengikuti PDF: judul dan nama sekolah hitam tebal di tengah, garis aksen warna tema, meta rata kiri ukuran 9 pt (catatan hari libur merah), header tabel berwarna tema dengan teks kontras, garis tabel abu-abu, serta legenda setelah tabel dengan teks yang sama seperti PDF.
- Laporan rentang menampilkan tabel ringkasan per kelas di atas tabel siswa seperti pada PDF, dan laporan bulanan memakai teks legenda serta pewarnaan hari libur/akhir pekan yang sama dengan PDF.
- Blok tanda tangan berada setelah legenda.
- Susunan tiga kolom tanpa garis, tanpa isian warna, dan rata kiri: kolom kiri ±46% (**Wakil Kepala Bidang Kesiswaan,**) dengan indentasi kiri 8 mm agar seimbang dengan margin kanan blok Staf TU, kolom tengah ±34% (**Mengetahui,** / **Kepala Sekolah**), kolom kanan ±20% (tempat/tanggal di atas **Staf TU/Petugas Kesiswaan,**).
- Tiap blok memuat jabatan, ruang tanda tangan, nama bergaris bawah, dan NIP. Panjang garis bawah nama disamakan dengan panjang teks NIP. Blok **Mengetahui, / Kepala Sekolah** dirapatkan ke tengah halaman (diukur dari lebar teks terpanjangnya) sehingga bergeser sedikit ke kiri dari posisi kolom tengah lama.
- Tidak ada format wrap text pada sel Excel.
- Pembagian kolom mengikuti lebar kolom laporan, bukan jumlah kolom, agar tetap terbaca pada laporan bulanan yang punya 31 kolom tanggal.

### PDF

- Blok tanda tangan berada setelah tabel dan keterangan status dengan posisi proporsional yang sama seperti Excel: Wakil Kepala Bidang Kesiswaan di kiri, tempat/tanggal dan Staf TU/Petugas Kesiswaan di kanan, serta Mengetahui / Kepala Sekolah di tengah bawah; nama bergaris bawah.
- Blok tanda tangan selalu berada di halaman yang sama dengan baris terakhir tabel siswa. Bila ruang di halaman terakhir tidak cukup, beberapa baris terakhir tabel dipindahkan ke halaman baru bersama blok tanda tangan (tabel tidak pernah berakhir sendirian di halaman berbeda dari tanda tangan).
- Nama panjang dipotong otomatis mengikuti lebar kolom tanda tangan.

### Nilai kosong

Kolom nama yang kosong ditampilkan sebagai garis titik-titik dan NIP sebagai `NIP ............................`, sehingga laporan tetap layak dicetak untuk ditandatangani manual.

## Berkas terkait

- `supabase/migrations/0068_report_signature_block.sql`
- `supabase/tests/database/report_signature_smoke.sql`
- `src/features/reports/signature.ts`
- `src/features/reports/export.ts`
- `src/features/reports/pdf.ts`
- `src/features/settings/settings-page.tsx`

## Verifikasi

- Smoke test database `report_signature_smoke.sql` lulus: nilai tersimpan setelah trim, versi kebijakan naik sekali, replay idempoten, NIP lebih dari 40 karakter ditolak, dan kolom ikut pada payload backup.
- Smoke test `daily_monthly_reports_smoke.sql` dan `fase2_rpc_smoke.sql` lulus.
- Typecheck, lint, unit test, dan build lulus.
