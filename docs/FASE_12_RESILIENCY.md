# Presisi7: Ketahanan Aplikasi

Status per 11 Desember 2026. Menangani kegagalan render, kegagalan memuat chunk setelah deploy baru, dan aksesibilitas navigasi keyboard.

## Penanganan error

- `AppErrorBoundary` membungkus seluruh aplikasi. Bila render gagal, pengguna melihat halaman **Aplikasi gagal dimuat** dengan tombol muat ulang dan tautan ke dashboard.
- Router memakai `errorElement` di root sehingga error pada halaman mana pun menampilkan **Halaman gagal dimuat**, bukan layar bawaan React Router.
- Pesan teknis hanya ditampilkan saat `import.meta.env.DEV`; build produksi tidak membocorkan detail internal.
- Error tetap dicatat ke console agar bisa ditelusuri dari log browser.

## Pemulihan chunk setelah deploy

- File `src/lib/preload-recovery.ts` mendengarkan event `vite:preloadError`.
- Saat chunk halaman gagal diunduh (biasanya karena deploy baru mengganti nama file), aplikasi memuat ulang halaman sekali.
- Waktu reload terakhir disimpan di `sessionStorage`. Reload berikutnya diblokir selama 10 detik agar tidak terjadi loop.
- Bila masih gagal setelah itu, error boundary yang menampilkan pesan ke pengguna.

## Aksesibilitas navigasi

- Tautan **Lewati ke konten utama** adalah elemen fokus pertama di setiap halaman aplikasi.
- Menekan Enter memindahkan fokus ke `<main id="main-content">`.
- `NavLink` sudah memberi `aria-current` pada menu aktif.
- Panel notifikasi menutup dengan Escape dan klik di luar.

## Verifikasi

- Unit test `src/lib/preload-recovery.test.ts`: reload pertama diizinkan, reload berulang dalam 10 detik diblokir, timestamp rusak dianggap kosong.
- Total unit test: **46 test, 8 file**.
- `npm run typecheck`, `npm run lint`, `npm test`, `npm run build`: lulus.
- `npm run test:e2e` pada preview produksi: **13 langkah lulus**, termasuk fokus tautan lewati navigasi, 0 console error, 0 respons gagal.
