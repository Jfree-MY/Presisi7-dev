# Presisi7: Layar Audit

Status per 10 Desember 2026. Halaman `/audit` menampilkan riwayat aktivitas operasional dan tindakan akun untuk Admin dan Staff TU.

## Akses

- Menu **Audit** muncul untuk role `admin` dan `petugas_tu`.
- Admin melihat seluruh catatan audit.
- Staff TU hanya menerima subset dari RPC `rpc_list_audit_logs`, yaitu kehadiran, pengajuan izin/sakit, dan kartu QR.
- Role lain yang membuka `/audit` langsung mendapat panel batas akses.
- Pemeriksaan otorisasi tetap dilakukan di server. Menyembunyikan menu hanya lapisan kenyamanan.

## Fitur

### Filter

- Rentang tanggal **Dari** dan **Sampai**, default 30 hari terakhir sampai hari ini.
- Rentang maksimal 366 hari. Filter tidak valid menampilkan peringatan dan tidak memanggil RPC.
- Jenis aksi dikelompokkan: Akun, Kelas & siswa, Kehadiran & pengajuan, QR & perangkat, serta Jadwal & kalender.
- Pilihan jumlah baris 25, 50, atau 100.
- Tombol **Muat ulang** untuk mengambil data terbaru.

### Tabel

- Kolom waktu memakai zona Asia/Jakarta.
- Aktor menampilkan nama dan role snapshot saat aksi terjadi.
- Aksi menampilkan label Indonesia dan kode aksi asli.
- Objek menampilkan nama tabel dan potongan record id.
- Ringkasan dibuat otomatis dari data baru atau data lama: nama akun, role, status aktif, nama kelas, jumlah siswa masuk/keluar, jumlah QR dicabut, dan alasan bila ada.
- Pagination menampilkan rentang baris dan halaman saat total melebihi ukuran halaman.

### Detail

- Tombol **Detail** membuka dialog berisi waktu, aktor, aksi, objek, alasan, data lama, data baru, kode aksi, dan correlation id.
- JSON ditampilkan rapi dan hanya dapat dibaca. Tidak ada tombol ubah atau hapus.
- Password, token, secret, dan path tidak pernah ditulis ke audit payload oleh backend.

## Implementasi

- Halaman: `src/features/audit/audit-page.tsx`.
- Dialog detail: `src/features/audit/audit-detail-dialog.tsx`.
- Hook RPC: `src/features/audit/queries.ts`.
- Label aksi, pengelompokan filter, dan ringkasan: `src/features/audit/actions.ts`.
- Unit test: `src/features/audit/actions.test.ts`.
- Tidak ada migrasi baru. RPC `rpc_list_audit_logs` dan tabel append-only `audit_logs` sudah tersedia.

## Verifikasi

- Uji browser sebagai Admin:
  - Menu **Audit** tampil dan halaman memuat 81 catatan pada filter default.
  - Filter aksi **Password direset** menyisakan 1 catatan dengan kode `user.password_reset`.
  - Dialog detail menampilkan data lama/baru dan kode aksi.
  - Pagination berpindah ke halaman 2.
  - Mobile 390 px: tanpa overflow halaman; tabel dapat digeser di dalam panel.
  - 0 console error.
- Unit test ringkasan audit lulus untuk aksi akun, pembuatan kelas, enrollment, fallback alasan, dan pemetaan label.
- `npm run typecheck`, `npm run lint`, `npm test`, dan `npm run build` lulus.

## Sisa pekerjaan

1. Notifikasi pengajuan dan alpa.
2. Optimasi bundle dengan lazy-load route berat.
