import { getSupabase } from "./supabase";

type EdgeSuccess<T> = {
  success: true;
  code: string;
  message: string;
  data: T;
};

export class EdgeFunctionError extends Error {
  readonly code: string;
  readonly status: number;

  constructor(message: string, code: string, status: number) {
    super(message);
    this.name = "EdgeFunctionError";
    this.code = code;
    this.status = status;
  }
}

export async function invokeEdgeFunction<T>(name: string, body: unknown): Promise<T> {
  const client = getSupabase();
  const { data: sessionData, error: sessionError } = await client.auth.getSession();
  if (sessionError || !sessionData.session) {
    throw new Error("Sesi tidak valid. Silakan login ulang.");
  }

  const url = `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/${name}`;
  const response = await fetch(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${sessionData.session.access_token}`,
      apikey: import.meta.env.VITE_SUPABASE_ANON_KEY,
    },
    body: JSON.stringify(body),
  });

  let payload: unknown;
  try {
    payload = await response.json();
  } catch {
    throw new Error("Respons server tidak valid.");
  }

  const result = payload as Partial<EdgeSuccess<T>> & { message?: string; code?: string };
  if (!response.ok || result.success !== true) {
    throw new EdgeFunctionError(
      result.message ?? "Permintaan ke server gagal.",
      result.code ?? "EDGE_ERROR",
      response.status,
    );
  }

  return result.data as T;
}
