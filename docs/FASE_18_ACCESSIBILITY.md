# Presisi7: Audit Aksesibilitas

Status per 13 Desember 2026. Audit memakai **axe-core** melalui Playwright pada build produksi.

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
