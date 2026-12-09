import {
  httpStatusForRpc,
  isRecord,
  json,
  preflight,
  transportError,
} from "../_shared/http.ts";
import { bearerToken, userClient } from "../_shared/supabase.ts";

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const TOKEN_PATTERN = /^[a-f0-9]{64}$/i;
const MODES = new Set(["auto", "check_in", "check_out"]);

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return preflight();
  if (req.method !== "POST") {
    return transportError("METHOD_NOT_ALLOWED", "Gunakan POST.", 405);
  }

  const contentLength = Number(req.headers.get("Content-Length") ?? "0");
  if (contentLength > 8192) {
    return transportError("PAYLOAD_TOO_LARGE", "Payload terlalu besar.", 413);
  }

  const authorization = req.headers.get("Authorization") ?? "";
  if (!bearerToken(req)) {
    return transportError("UNAUTHENTICATED", "Sesi tidak valid.", 401);
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return transportError("VALIDATION_ERROR", "Body JSON tidak valid.", 400);
  }

  if (!isRecord(body)) {
    return transportError("VALIDATION_ERROR", "Body JSON tidak valid.", 400);
  }

  const rawToken = typeof body.raw_token === "string" ? body.raw_token.trim() : "";
  const deviceId = typeof body.device_id === "string" ? body.device_id.trim() : "";
  const deviceSecret =
    typeof body.device_secret === "string" ? body.device_secret.trim() : "";
  const mode = typeof body.mode === "string" ? body.mode.trim() : "auto";
  const idempotencyKey =
    typeof body.idempotency_key === "string" ? body.idempotency_key.trim() : "";

  if (!TOKEN_PATTERN.test(rawToken)) {
    return transportError("INVALID_QR_TOKEN", "Token QR tidak valid.", 400);
  }
  if (!UUID_PATTERN.test(deviceId)) {
    return transportError("VALIDATION_ERROR", "Perangkat tidak valid.", 400);
  }
  if (deviceSecret.length < 1 || deviceSecret.length > 200) {
    return transportError("VALIDATION_ERROR", "Secret perangkat tidak valid.", 400);
  }
  if (!MODES.has(mode)) {
    return transportError("VALIDATION_ERROR", "Mode scan tidak valid.", 400);
  }
  if (!UUID_PATTERN.test(idempotencyKey)) {
    return transportError(
      "VALIDATION_ERROR",
      "Idempotency key wajib berupa UUID.",
      400,
    );
  }

  const supabase = userClient(authorization);
  const { data, error } = await supabase.rpc("rpc_scan_qr_attendance", {
    p_raw_token: rawToken,
    p_device_id: deviceId,
    p_device_secret: deviceSecret,
    p_mode: mode,
    p_idempotency_key: idempotencyKey,
  });

  if (error) {
    return transportError(
      "INTERNAL_ERROR",
      "Permintaan scan gagal diproses.",
      500,
    );
  }

  return json(data, httpStatusForRpc(data));
});
