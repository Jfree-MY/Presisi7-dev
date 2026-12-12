# Presisi7: Scanner Webcam dan Perangkat USB

Status per 12 Desember 2026. Perbaikan untuk webcam yang menampilkan preview tetapi tidak pernah membaca QR, serta dukungan scanner barcode/QR USB HID.

## Webcam

### Perubahan

- **Pemilih kamera** di halaman scanner. Pilihan disimpan di `localStorage` dan dipakai lagi pada kunjungan berikutnya.
- Tombol **Ganti kamera** untuk berpindah depan/belakang, termasuk saat kamera sedang aktif (stream dihentikan lalu dimulai ulang).
- Jika browser ponsel hanya melaporkan satu kamera, tombol yang sama memakai `facingMode` (`environment`/`user`) sebagai fallback.
- Daftar kamera diperbarui setelah stream pertama aktif; beberapa browser ponsel baru menampilkan semua kamera setelah izin diberikan.
- Pemilihan default tidak lagi memakai kamera terakhir. Kamera virtual (OBS, Snap, ManyCam, DroidCam, Iriun, dsb.) dilewati bila ada kamera fisik.
- **Penting:** `html5-qrcode` mengabaikan argumen `cameraId` bila `config.videoConstraints` diisi. Karena itu `deviceId`/`facingMode` sekarang dimasukkan langsung ke `videoConstraints`, sehingga pilihan kamera benar-benar dipakai oleh browser.
- Izin kamera diminta lebih dulu bila label perangkat masih kosong.
- `qrbox` responsif (~70% sisi terpendek) dan `aspectRatio: 1` dihapus.
- Video tidak lagi memakai `object-fit: cover` + `max-height`, sehingga area scan sejajar dengan gambar.
- Resolusi ideal 1280×720, `fps` 12, dan `focusMode: continuous` dicoba bila didukung.
- **Mode kompatibilitas** mematikan BarcodeDetector native dan memakai ZXing. Berguna bila preview jalan tetapi QR tidak terbaca.
- Pesan error dibedakan: izin ditolak, kamera tidak ditemukan, kamera dipakai aplikasi lain, dan resolusi tidak didukung.
- Panel info menampilkan label kamera dan resolusi aktif.

### Troubleshooting

1. Pastikan situs dibuka lewat HTTPS atau `localhost`.
2. Pilih kamera yang benar; hindari kamera virtual.
3. Di ponsel, gunakan tombol **Ganti kamera** untuk berpindah depan/belakang saat kamera aktif. Dropdown kamera juga bisa dipakai; memilih kamera akan menghentikan dan memulai ulang stream.
4. Aktifkan **Mode kompatibilitas**, lalu mulai kamera lagi.
5. Tutup Zoom/Teams/OBS yang memakai kamera.
6. Dekatkan kartu sampai QR memenuhi bingkai dan fokus.
7. Jika tetap gagal, coba browser lain (Chrome/Edge) dan kamera lain.

## Scanner USB HID

Scanner barcode/QR USB umumnya bekerja sebagai keyboard: mengetik token lalu Enter.

### Perubahan

- Input **Token / scanner perangkat** otomatis fokus saat halaman dibuka, saat jendela kembali aktif, dan setelah setiap scan.
- Suffix **Enter** dan **Tab** diproses.
- Penangkapan keyboard global saat fokus tidak berada di input lain, sehingga scan tetap masuk meski halaman baru dibuka.
- Hasil scan dinormalisasi: spasi/CR/LF dibuang, huruf diubah ke lowercase, dan token 64-hex diekstrak dari prefix/suffix atau URL.
- Tombol **Fokuskan scanner** untuk mengembalikan fokus ke input.

### Konfigurasi scanner yang disarankan

- Mode: **HID keyboard / keyboard wedge**.
- Suffix: **Enter** (Tab juga didukung).
- Prefix: kosong.
- Layout keyboard: **US**.
- Uji di Notepad: scan kartu, pastikan 64 karakter hex muncul lalu baris baru.

Barcode NIS 1D belum didukung karena token QR berbeda dari NIS. Jika dibutuhkan, perlu alur keamanan baru untuk memetakan NIS ke token aktif.

## Mode layar penuh (monitor eksternal / TV)

- Tombol **Layar penuh** di header scanner memakai Fullscreen API pada elemen halaman scanner.
- Jika browser TV tidak mendukung Fullscreen API atau menolaknya, aplikasi otomatis memakai **mode CSS fullscreen** (`position: fixed`, menutupi seluruh viewport).
- Saat aktif:
  - kamera dan panel hasil membesar; nama siswa/status memakai ukuran font besar,
  - riwayat sesi tetap terlihat,
  - tombol berubah menjadi **Keluar**; tombol `Escape` juga keluar dari mode CSS.
- Layout otomatis menumpuk pada layar sempit; pada TV/monitor lebar memakai dua kolom.
- **Wake lock** diminta saat kamera aktif agar layar TV/tablet tidak tidur. Wake lock dilepas saat kamera dihentikan atau halaman ditinggalkan, dan diminta ulang saat tab kembali terlihat (browser yang mendukung).
- Mode scan (`Otomatis`/`Masuk`/`Pulang`) dapat diganti saat kamera aktif dan pilihan terakhir disimpan di `localStorage`.

## Performa scan

- Saat QR terbaca, kamera **dipause** (`scanner.pause(true)`), bukan dihentikan dan diinisialisasi ulang.
- Setelah hasil muncul (~1,2 detik), scanner **resume** (`scanner.resume()`), sehingga scan berikutnya tidak perlu membuka kamera dari awal.
- Ini menghilangkan delay stop/start kamera yang sebelumnya terjadi pada setiap scan.
- Overlay "Memproses token..." tetap tampil selama request ke server.
- Jika pause tidak didukung, scanner tetap berjalan dan resume diabaikan dengan aman.
- Web client memanggil RPC `rpc_scan_qr_attendance` **langsung melalui PostgREST**, bukan lewat Edge Function `scan-qr`. Ini menghapus satu hop jaringan. Edge Function tetap tersedia sebagai proxy kompatibilitas untuk klien lain.
- Benchmark dari mesin pengembangan: lewat Edge Function ±692 ms, langsung RPC ±554 ms; hemat ±140 ms per scan sebelum optimasi pause/resume.
- Durasi proses ditampilkan pada hasil scan dan riwayat (mis. `236 ms`), sehingga operator bisa membedakan lambat karena jaringan atau karena kamera.

## Umpan balik suara

- Beep singkat berbasis Web Audio: nada tinggi untuk scan berhasil, nada rendah untuk scan gagal.
- Dapat dimatikan lewat centang **Bunyi** di pengaturan scanner; pilihan disimpan di `localStorage`.
- Audio di-unlock saat pengguna menekan tombol kamera atau memproses token, sesuai kebijakan autoplay browser.

## Pengujian

- Unit test `src/features/scanner/token.test.ts`: normalisasi token, ekstraksi dari prefix/URL, penolakan input salah.
- Unit test `src/features/scanner/camera.test.ts`: prioritas kamera tersimpan, melewati kamera virtual, fallback ke kamera pertama, dan pemilihan kamera depan/belakang.
- Uji browser dengan kamera palsu: kamera aktif 1280×720, tombol **Ganti kamera** beralih ke `facingMode` belakang, **Layar penuh** masuk native fullscreen, tombol keluar mengembalikan layout, dan 0 console error.
- Uji pemrosesan token: riwayat menampilkan durasi (`236 ms` pada uji error) dan tidak ada console error.
- Uji mode scan: dropdown tetap aktif saat kamera berjalan; pilihan `check_out` tetap tersimpan setelah reload. `navigator.wakeLock` terdeteksi pada Chrome.
- Uji manual: webcam (mode normal dan kompatibilitas), scanner USB (Enter/Tab), bunyi sukses/gagal, serta tampilan TV/monitor eksternal.
