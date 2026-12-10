import { useQuery } from "@tanstack/react-query";
import { getSupabase } from "../../lib/supabase";
import { unwrapRpc } from "../../lib/rpc";
import type { Database } from "../../lib/database.types";

export type AuditRole = Database["public"]["Enums"]["app_role"];

export type AuditLogRow = {
  id: string;
  actor_id: string | null;
  actor_name: string | null;
  actor_role_snapshot: string | null;
  action: string;
  table_name: string;
  record_id: string | null;
  old_data: Record<string, unknown> | null;
  new_data: Record<string, unknown> | null;
  reason: string | null;
  correlation_id: string | null;
  created_at: string;
};

export type AuditFilters = {
  startDate: string;
  endDate: string;
  action: string;
  page: number;
  pageSize: number;
};

const dateFormatter = new Intl.DateTimeFormat("en-CA", {
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  timeZone: "Asia/Jakarta",
});

export function jakartaDateOffset(days: number): string {
  return dateFormatter.format(new Date(Date.now() + days * 86_400_000));
}

export function useAuditRole() {
  return useQuery({
    queryKey: ["my-role"],
    queryFn: async (): Promise<AuditRole | null> => {
      const { data, error } = await getSupabase().rpc("get_my_role");
      if (error) throw error;
      return (data ?? null) as AuditRole | null;
    },
  });
}

export function useAuditLogs(filters: AuditFilters, enabled: boolean) {
  return useQuery({
    queryKey: [
      "audit-logs",
      filters.startDate,
      filters.endDate,
      filters.action,
      filters.page,
      filters.pageSize,
    ],
    enabled,
    queryFn: async () => {
      const { data, error } = await getSupabase().rpc("rpc_list_audit_logs", {
        p_start_date: filters.startDate,
        p_end_date: filters.endDate,
        ...(filters.action ? { p_action: filters.action } : {}),
        p_limit: filters.pageSize,
        p_offset: (filters.page - 1) * filters.pageSize,
      });
      if (error) throw error;
      return unwrapRpc<{ logs: AuditLogRow[]; total: number }>(data);
    },
  });
}
