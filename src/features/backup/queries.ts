import { useQuery } from "@tanstack/react-query";
import { getSupabase } from "../../lib/supabase";
import { unwrapRpc } from "../../lib/rpc";
import { newUuid } from "../../lib/uuid";
import type { BackupPayload } from "./format";

export type BackupSummary = {
  school_name: string;
  generated_at: string;
  counts: Record<string, number>;
};

export type RestoreResult = {
  restored: Record<string, number>;
  reopened_requests?: number | undefined;
  accounts_restored?: number | undefined;
  accounts_existing?: number | undefined;
  accounts_skipped?: number | undefined;
};

export type ResetResult = {
  deleted: Record<string, number>;
};

export function useBackupSummary(enabled: boolean) {
  return useQuery({
    queryKey: ["backup-summary"],
    enabled,
    queryFn: async (): Promise<BackupSummary> => {
      const { data, error } = await getSupabase().rpc("rpc_backup_summary");
      if (error) throw error;
      return unwrapRpc<BackupSummary>(data);
    },
  });
}

export async function createBackupPayload(): Promise<BackupPayload> {
  const { data, error } = await getSupabase().rpc("rpc_create_backup");
  if (error) throw error;
  return unwrapRpc<BackupPayload>(data);
}

export async function restoreBackup(payload: BackupPayload, reason: string): Promise<RestoreResult> {
  const { data, error } = await getSupabase().rpc("rpc_restore_backup", {
    p_payload: payload as never,
    p_reason: reason,
    p_idempotency_key: newUuid(),
  });
  if (error) throw error;
  return unwrapRpc<RestoreResult>(data);
}

export async function resetAppData(reason: string, confirmation: string): Promise<ResetResult> {
  const { data, error } = await getSupabase().rpc("rpc_reset_app_data", {
    p_reason: reason,
    p_confirmation: confirmation,
    p_idempotency_key: newUuid(),
  });
  if (error) throw error;
  return unwrapRpc<ResetResult>(data);
}
