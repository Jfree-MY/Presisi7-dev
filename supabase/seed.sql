-- Safe baseline seed only. No user credentials or fixed admin password are seeded.
insert into public.school_settings (id, school_name, school_level)
values (1, 'Sekolah Presisi7', 'SMA')
on conflict (id) do nothing;
