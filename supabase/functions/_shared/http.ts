export const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type, x-cron-secret",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

export function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...corsHeaders,
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
    },
  });
}

export function preflight(): Response {
  return new Response(null, { status: 204, headers: corsHeaders });
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function transportError(
  code: string,
  message: string,
  status: number,
): Response {
  return json(
    {
      success: false,
      code,
      message,
      data: {},
      correlation_id: crypto.randomUUID(),
    },
    status,
  );
}

/**
 * RPCs return business failures inside a 200-shaped JSON envelope. The HTTP
 * boundary maps those codes to transport statuses without leaking internals.
 */
export function httpStatusForRpc(payload: unknown): number {
  if (!isRecord(payload)) return 502;

  if (payload.success === true) return 200;

  const code = typeof payload.code === "string" ? payload.code : "";

  if (code === "UNAUTHENTICATED") return 401;
  if (code === "FORBIDDEN") return 403;
  if (code === "RATE_LIMITED") return 429;
  if (
    code === "CONFLICT" ||
    code === "IDEMPOTENCY_CONFLICT" ||
    code === "ALREADY_RECORDED" ||
    code === "TOKEN_REVOKED"
  ) {
    return 409;
  }
  if (code === "INTERNAL_ERROR" || code === "CONFIG_ERROR") return 500;

  return 400;
}
