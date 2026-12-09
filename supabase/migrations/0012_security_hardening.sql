-- Presisi7 | Fase 2 | Migration 0012
-- Harden the helper installed by the platform. It is an event-trigger function
-- and must never be callable through the Data API.

revoke all on function public.rls_auto_enable() from public, anon, authenticated;

-- Future functions in the private schema inherit no client privileges.
alter default privileges in schema presisi7_private revoke execute on functions from public;
