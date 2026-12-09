export type RpcEnvelope<T> = {
  success: true;
  code: string;
  message: string;
  data: T;
  correlation_id: string;
};

export function unwrapRpc<T>(payload: unknown): T {
  if (typeof payload !== "object" || payload === null) {
    throw new Error("Respons server tidak valid.");
  }

  const record = payload as Record<string, unknown>;
  if (record.success !== true) {
    const message =
      typeof record.message === "string" && record.message.length > 0
        ? record.message
        : "Permintaan gagal diproses.";
    throw new Error(message);
  }

  return (record.data ?? {}) as T;
}
