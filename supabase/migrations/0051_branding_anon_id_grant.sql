-- Presisi7 | Migration 0051
-- Perbaikan grant branding publik: PostgREST membutuhkan izin SELECT pada
-- kolom yang dipakai di filter, bukan hanya kolom yang dikembalikan.
-- Tanpa grant `id`, permintaan anon `?id=eq.1` ditolak 42501.

grant select (id) on public.school_settings to anon;
