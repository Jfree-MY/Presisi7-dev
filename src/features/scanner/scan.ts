import { EdgeFunctionError } from "../../lib/functions";
import { getSupabase } from "../../lib/supabase";

export type ScanData = {
  attendance_id: string;
  student_name: string;
  nis: string;
  class_name: string | null;
  status: string;
  event_type: string;
  attendance_date: string;
  recorded_at: string;
  check_in_at: string | null;
  check_out_at: string | null;
  replayed: boolean;
};

type ScanInput = {
  rawToken: string;
  deviceId: string;
  deviceSecret: string;
  mode: string;
  idempotencyKey: string;
};

type RpcEnvelope = {
  success?: boolean;
  code?: string;
  message?: string;
  data?: unknown;
};

/**
 * Calls the RPC directly. The Edge Function `scan-qr` is a thin proxy, so
 * calling PostgREST removes one network hop from every scan.
 */
export async function submitScan(input: ScanInput): Promise<ScanData> {
  const { data, error } = await getSupabase().rpc("rpc_scan_qr_attendance", {
    p_raw_token: input.rawToken,
    p_device_id: input.deviceId,
    p_device_secret: input.deviceSecret,
    p_mode: input.mode,
    p_idempotency_key: input.idempotencyKey,
  });

  if (error) {
    throw new EdgeFunctionError(error.message, "NETWORK_ERROR", 0);
  }

  const payload = data as RpcEnvelope | null;
  if (!payload || payload.success !== true) {
    throw new EdgeFunctionError(
      payload?.message ?? "Scan gagal diproses.",
      payload?.code ?? "SCAN_ERROR",
      400,
    );
  }

  return payload.data as ScanData;
}
