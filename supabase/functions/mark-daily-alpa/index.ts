import {
  httpStatusForRpc,
  isRecord,
  json,
  preflight,
  transportError,
} from "../_shared/http.ts";
import { serviceClient } from "../_shared/supabase.ts";

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function safeEqual(left: string, right: string): boolean {
  if (left.length !== right.length) return false;
  let diff = 0;
  for (let index = 0; index < left.length; index += 1) {
    diff |= left.charCodeAt(index) ^ right.charCodeAt(index);
  }
  return diff === 0;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return preflight();
  if (req.method !== "POST") {
    return transportError("METHOD_NOT_ALLOWED", "Gunakan POST.", 405);
  }

  const expectedSecret = Deno.env.get("CRON_SECRET");
  if (!expectedSecret) {
    return transportError(
      "CONFIG_ERROR",
      "CRON_SECRET belum dikonfigurasi.",
      503,
    );
  }

  const providedSecret = req.headers.get("x-cron-secret") ?? "";
  if (!safeEqual(providedSecret, expectedSecret)) {
    return transportError("FORBIDDEN", "Kredensial scheduler tidak valid.", 403);
  }

  let body: unknown = {};
  if (req.headers.get("Content-Length") !== "0") {
    try {
      body = await req.json();
    } catch {
      body = {};
    }
  }

  let runId = crypto.randomUUID();
  if (isRecord(body) && typeof body.run_id === "string") {
    const candidate = body.run_id.trim();
    if (!UUID_PATTERN.test(candidate)) {
      return transportError("VALIDATION_ERROR", "Run id tidak valid.", 400);
    }
    runId = candidate;
  }

  const supabase = serviceClient();
  const { data, error } = await supabase.rpc("rpc_mark_daily_alpa", {
    p_run_id: runId,
  });

  if (error) {
    return transportError(
      "INTERNAL_ERROR",
      "Job alpa gagal dijalankan.",
      500,
    );
  }

  return json(data, httpStatusForRpc(data));
});
