-- Presisi7 | Migration 0066
-- Event khusus untuk perubahan otomatis hadir/terlambat menjadi bolos saat
-- siswa tidak melakukan scan pulang sampai batas akhir jam pulang.
-- Nilai enum ditambahkan pada migrasi terpisah agar dapat dipakai oleh
-- migrasi berikutnya dalam transaksi yang berbeda.

alter type public.attendance_event_type add value if not exists 'auto_bolos';
