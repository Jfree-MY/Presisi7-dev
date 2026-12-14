# Presisi7: Audit Aksesibilitas

Status per 14 Desember 2026. Audit memakai **axe-core** melalui Playwright pada dev server (dan sebelumnya build produksi).

## Cakupan

Halaman yang diaudit dengan tag WCAG 2.0/2.1 level A dan AA:

- `/login`
- `/dashboard`
- `/laporan`
- `/pengaturan`
- `/audit`
- `/akun`
- `/akun-saya`
- `/scan`

Selain halaman, audit juga membuka dan memeriksa komponen interaktif:

- panel notifikasi di dashboard,
- dialog tambah/ubah kelas di `/kelas`,
- dialog absensi manual di `/laporan`.

## Hasil

- Sebelum perbaikan: 6 temuan **serious**, semuanya `color-contrast`.
- Setelah perbaikan: **0 pelanggaran** di 8 halaman dan 3 dialog/panel.

Penyebab: warna muted `#64748B` hanya mencapai rasio kontras 4,40:1 pada latar `#F4F6FA`, di bawah ambang 4,5:1 untuk teks normal.

Perbaikan: seluruh penggunaan `#64748B` diganti `#55657E` (5,47:1 pada canvas, 5,92:1 pada putih). Ini mencakup `.muted`, tab laporan, breadcrumb, placeholder, dan label sekunder.

## Audit UI/UX 14 Desember 2026

Audit ulang dengan axe-core: **0 pelanggaran** pada 8 halaman dan 3 dialog/panel. Pemeriksaan manual visual (desktop 1440×900 dan mobile 390×844) menemukan dan memperbaiki:

- **Navigasi terpotong.** 15 item menu tidak muat di rail 88px pada layar 900px; item bawah (Pengaturan, Laporan, Audit) tidak terlihat tanpa scrollbar. Rail dipadatkan (item 48px), scrollbar tipis ditampilkan, dan item aktif otomatis digulir ke tampilan.
- **Status menu ganda.** `NavLink` `/akun` juga cocok dengan `/akun-saya`; semua tautan kini memakai `end`.
- **Label lingkungan salah.** Pil topbar selalu menulis "Development" di produksi. Kini "Produksi" saat build produksi dan "Mode uji" saat dev, dengan titik hijau/oranye.
- **Sisa teks Inggris.** "Workspace", "Student Attendance System", "Check-in/Check-out" diganti "Presisi7", "Sistem Presensi Siswa", "Masuk/Pulang".
- **Target sentuh kecil.** Tombol ikon topbar 34px dinaikkan ke 40px (44px di layar ≤800px).
- **Teks sangat kecil dan kontras rendah.** Label rail dan metadata profil 9px dinaikkan; label hari matriks `#94A3B8` (2,5:1) diganti `#64748B` (4,6:1); sel kosong dan tanggal akhir pekan dipertegas.
- **Chip "0" menggantung** di panel pengajuan pada mobile; chip hanya tampil bila ada pengajuan menunggu.
- **Breadcrumb membungkus** ke baris kedua di topbar mobile; sekarang satu baris dan terpotong dengan elipsis.
- **Autofokus login** pada kolom identitas.

## Menjalankan ulang

```powershell
$env:P7_BASE_URL = "https://presisi7-ejq.pages.dev"
$env:P7_TEST_EMAIL = "<akun-admin-uji>"
$env:P7_TEST_PASSWORD = "<password>"
npm run test:a11y
```

Script mencetak JSON pelanggaran per halaman dan ringkasan impact ke stderr. Gunakan akun uji sementara dan hapus setelah audit.

## Catatan

- Produksi memakai CSP `script-src 'self'`, sehingga runner audit membuka browser context dengan `bypassCSP` agar axe-core dapat disuntikkan. Ini hanya memengaruhi proses audit, bukan aplikasi.
- Jalankan audit ulang setelah perubahan warna, layout, atau komponen form.
