-- Presisi7 | Migration 0046
-- Audit page filters by action and date range; this index supports that path
-- without scanning the growing append-only table.

create index if not exists audit_logs_action_created_idx
on public.audit_logs (action, created_at desc);
