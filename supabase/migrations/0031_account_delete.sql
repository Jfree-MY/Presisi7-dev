-- Account deletion support.
-- Audit and attendance history stay immutable, but an actor reference may be
-- cleared to null when its profile is deleted. This lets admin remove accounts
-- without destroying transaction history.

create or replace function public.prevent_append_only_mutation()
returns trigger
language plpgsql
set search_path = pg_catalog
as $$
begin
  if tg_op = 'UPDATE'
     and old.actor_id is not null
     and new.actor_id is null
     and (to_jsonb(old) - 'actor_id') = (to_jsonb(new) - 'actor_id') then
    return new;
  end if;

  raise exception using errcode = '55000', message = 'APPEND_ONLY_RECORD';
end;
$$;

alter table public.audit_logs
  drop constraint audit_logs_actor_id_fkey;
alter table public.audit_logs
  add constraint audit_logs_actor_id_fkey
  foreign key (actor_id) references public.profiles(id) on delete set null;

alter table public.attendance_events
  drop constraint attendance_events_actor_id_fkey;
alter table public.attendance_events
  add constraint attendance_events_actor_id_fkey
  foreign key (actor_id) references public.profiles(id) on delete set null;

alter table public.attendance_requests
  drop constraint attendance_requests_submitted_by_fkey;
alter table public.attendance_requests
  alter column submitted_by drop not null;
alter table public.attendance_requests
  add constraint attendance_requests_submitted_by_fkey
  foreign key (submitted_by) references public.profiles(id) on delete set null;

alter table public.attendance_requests
  drop constraint attendance_requests_reviewed_by_fkey;
alter table public.attendance_requests
  add constraint attendance_requests_reviewed_by_fkey
  foreign key (reviewed_by) references public.profiles(id) on delete set null;

alter table presisi7_private.device_pairings
  drop constraint device_pairings_created_by_fkey;
alter table presisi7_private.device_pairings
  alter column created_by drop not null;
alter table presisi7_private.device_pairings
  add constraint device_pairings_created_by_fkey
  foreign key (created_by) references public.profiles(id) on delete set null;
