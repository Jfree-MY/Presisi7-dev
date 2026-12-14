# Presisi7: Cetak ulang kartu QR dan aksi massal

Status per 14 Desember 2026.

## Masalah

QR pada kartu sebelumnya hanya dapat dibuat dari *raw token* yang ditampilkan sekali saat penerbitan. Akibatnya "Cetak per kelas" harus menerbitkan ulang token semua siswa, mencabut kartu lama, dan menambah baris `qr_tokens` setiap kali mencetak.

## Solusi

Kartu sekarang memakai **ID token** (UUID) sebagai isi QR. ID ini sudah tersimpan di `qr_tokens.id` dan stabil selama token aktif, sehingga:

- Kartu dapat dicetak ulang kapan saja tanpa membuat token baru.
- Tidak ada baris `qr_tokens` baru saat mencetak.
- Kartu lama yang sudah telanjur memakai token 64-hex tetap berfungsi.

Scanner (`rpc_scan_qr_attendance`) menerima dua format:

| Isi QR | Cara validasi |
| --- | --- |
| UUID token | Cari `qr_tokens.id`, pastikan belum dicabut, lalu lanjutkan ke alur scan yang sama. |
| 64 hex (kartu lama) | Hash SHA-256 lalu cocokkan `token_hash` seperti sebelumnya. |

Keduanya berakhir pada baris token yang sama, sehingga idempotensi, rate limit, audit, dan aturan jadwal tidak berubah. Normalisasi input scanner juga menerima UUID di dalam teks/URL yang ikut terbaca.

## Perubahan halaman QR siswa

- Checkbox per siswa dan **Pilih semua di halaman ini**.
- Tombol **Pilih semua N siswa** memilih seluruh hasil filter (maksimal 1000 siswa sekali proses).
- Bar aksi massal:
  - **Terbitkan kartu (n)** hanya untuk siswa terpilih yang belum punya kartu.
  - **Cetak kartu (n)** membuka pratinjau/PDF dari kartu yang sudah ada tanpa menulis data.
  - **Cabut kartu (n)** mencabut semua kartu terpilih dengan satu alasan.
- **Cetak per kelas** sekarang hanya mengambil kartu aktif milik kelas tersebut. Siswa tanpa kartu dilewati dan dilaporkan. Tidak ada token baru.
- Baris siswa:
  - Belum punya kartu: **Terbitkan**.
  - Sudah punya: **Cetak**, **Terbitkan ulang** (dengan konfirmasi dan alasan), **Cabut**.
- Ringkasan status: jumlah kartu aktif, belum punya, dan total siswa sesuai filter.
- **Unduh CSV status** berisi NIS, nama, kelas, status kartu, dan tanggal terbit. Tidak memuat token.

## RPC baru

| RPC | Akses | Fungsi |
| --- | --- | --- |
| `rpc_bulk_revoke_qr_tokens(uuid[], text, uuid)` | admin, TU | Cabut maksimal 500 kartu dalam satu transaksi, audit per token, idempotent. |
| `rpc_qr_summary(uuid, text)` | admin, TU | Hitung total, aktif, dan belum punya kartu sesuai filter kelas/pencarian. |
| `rpc_scan_qr_attendance(...)` | admin, TU, piket | Diperbarui: menerima UUID token atau 64 hex lama. UUID dicari langsung ke `qr_tokens.id`; token lama tetap di-hash SHA-256. |

## Keamanan

- ID token adalah UUID acak 122 bit dan hanya dapat dibaca admin/TU lewat RPC status; tabel `qr_tokens` tidak memiliki grant DML langsung.
- Tidak ada token mentah baru yang disimpan.
- Mencetak tidak menulis audit karena tidak mengubah data.
- Menerbitkan ulang tetap menulis audit `qr_token.issue` dan mencabut kartu lama.

## Verifikasi

- `supabase/tests/database/qr_reprint_bulk_smoke.sql`: UUID token dikenali scanner, UUID asing ditolak, ringkasan benar, cabut massal menghitung token aktif dan melewati token yang sudah dicabut. Semua rollback.
- Unit test `src/features/scanner/token.test.ts`: normalisasi token 64 hex, UUID, dan UUID di dalam teks.
- Browser: cetak per kelas 11 kartu tanpa menambah `qr_tokens` (total dan aktif tidak berubah, audit QR tidak bertambah), pilih semua, cetak kartu terpilih, dialog cabut massal, unduh CSV, 375 px tanpa overflow, axe 0 pelanggaran.
- PDF dibuat dari tangkapan DOM kartu yang sama dengan pratinjau (html2canvas), bukan digambar ulang manual. Seluruh lembar kartu ditangkap sekali lalu dipotong per kartu, dengan cache per token; 11 kartu selesai sekitar 1,7 detik dan sekitar 0,5 MB (2 halaman).
- Cetak browser memakai lembar cetak terpisah (portal di luar `#root`), sehingga latar dialog/backdrop tidak ikut tercetak. Grid 2 kolom dipusatkan dengan margin kiri-kanan sama, `print-color-adjust: exact` menjaga warna bar tema, semua kartu terpaginasikan (11 kartu = 2 halaman), dan kartu terakhir yang ganjil dipusatkan. Satu kartu dicetak di tengah halaman A4.
