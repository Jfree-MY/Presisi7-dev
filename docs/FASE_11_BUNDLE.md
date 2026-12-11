# Presisi7: Pemuatan Bundle Bertahap

Status per 11 Desember 2026. Halaman dan pustaka berat dimuat hanya saat dibutuhkan agar login dan dashboard pertama lebih cepat.

## Perubahan

- Semua halaman di `src/app/router.tsx` memakai `React.lazy` dan `Suspense`.
- `AppShell` menampilkan `PageFallback` saat chunk halaman sedang diunduh.
- Grafik tren dashboard memuat `recharts` secara terpisah lewat `trend-chart.tsx`.
- Ekspor Excel (`xlsx-js-style`), PDF (`jspdf`), dan kamera scanner (`html5-qrcode`) sudah memakai `import()` dinamis.
- `vite.config.ts` memisahkan vendor agar cache browser stabil:
  - `vendor-react`
  - `vendor-supabase`
  - `vendor-router`
  - `vendor-query`
  - `vendor-icons`

## Hasil build

| Ukuran | Sebelum | Sesudah |
| --- | --- | --- |
| Chunk entry utama | 1.430,94 kB (403,86 kB gzip) | 18,64 kB (6,35 kB gzip) |
| Total JS awal (entry + vendor) | 1.430,94 kB (403,86 kB gzip) | ± 614 kB (± 183 kB gzip) |
| Grafik dashboard | ikut chunk utama | 426,66 kB, dimuat setelah dashboard tampil |
| Excel | 870 kB | tetap 870 kB, hanya saat ekspor |

## Bukti pemisahan

Uji jaringan pada build produksi (`npm run preview`):

- Halaman `/login` tidak memuat `dashboard-page`, `trend-chart`, atau `xlsx`.
- Setelah login, `dashboard-page` dan `trend-chart` baru diunduh.
- `npm run test:e2e` lulus pada preview produksi: 12 langkah, 0 console error, 0 respons gagal.

## Aturan lanjutan

- Halaman baru di router wajib memakai `lazy(() => import(...))`, bukan import statis.
- Pustaka > 100 kB yang tidak dibutuhkan saat halaman pertama harus diimpor dinamis.
- Setelah menambah halaman, cek `npm run build` dan pastikan chunk entry tidak kembali membesar.
- `chunkSizeWarningLimit` disetel 900 kB karena satu-satunya chunk besar tersisa adalah eksportir Excel yang dimuat sesuai permintaan.
