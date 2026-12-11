-- Presisi7 | Migration 0041
-- Security hardening based on Supabase security advisors.
--
-- 1. Trigger functions do not need to be callable through PostgREST. They run
--    as table triggers regardless of EXECUTE grants, so we remove the default
--    PUBLIC grant and the anon/authenticated grants. This closes an unnecessary
--    surface without changing behavior.
-- 2. Helper/trigger functions in presisi7_private were already unreachable
--    (the schema is not exposed), but revoking EXECUTE keeps the intent
--    explicit if the schema grants ever change.

revoke all on function public.set_updated_at() from public;
revoke all on function public.set_updated_at() from anon;
revoke all on function public.set_updated_at() from authenticated;

revoke all on function public.prevent_append_only_mutation() from public;
revoke all on function public.prevent_append_only_mutation() from anon;
revoke all on function public.prevent_append_only_mutation() from authenticated;

revoke all on function presisi7_private.notify_profile_created() from public;
revoke all on function presisi7_private.notify_profile_created() from anon;
revoke all on function presisi7_private.notify_profile_created() from authenticated;

revoke all on function presisi7_private.notify_request_created() from public;
revoke all on function presisi7_private.notify_request_created() from anon;
revoke all on function presisi7_private.notify_request_created() from authenticated;

revoke all on function presisi7_private.notify_request_reviewed() from public;
revoke all on function presisi7_private.notify_request_reviewed() from anon;
revoke all on function presisi7_private.notify_request_reviewed() from authenticated;
