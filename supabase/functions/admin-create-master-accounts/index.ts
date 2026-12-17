import {
  isRecord,
  json,
  preflight,
  transportError,
} from "../_shared/http.ts";
import { bearerToken, serviceClient } from "../_shared/supabase.ts";
import { mapWithConcurrency } from "../_shared/concurrency.ts";

const STAFF_ROLES = new Set([
  "admin",
  "petugas_tu",
  "wali_kelas",
]);
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MAX_ROWS = 100;
const ROW_CONCURRENCY = 4;

type InputRow = {
  full_name: string;
  email: string;
  role: string;
};

type CreatedRow = {
  user_id: string;
  email: string;
  full_name: string;
  role: string;
  temporary_password: string;
};

type FailedRow = {
  row: number;
  email: string;
  reason: string;
};

type RowOutcome =
  | { created: CreatedRow; failed?: undefined }
  | { created?: undefined; failed: FailedRow };

function generatePassword(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

function readRow(value: unknown): InputRow | null {
  if (!isRecord(value)) return null;
  return {
    full_name: typeof value.full_name === "string" ? value.full_name.trim() : "",
    email: typeof value.email === "string" ? value.email.trim().toLowerCase() : "",
    role: typeof value.role === "string" ? value.role.trim() : "",
  };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return preflight();
  if (req.method !== "POST") {
    return transportError("METHOD_NOT_ALLOWED", "Gunakan POST.", 405);
  }

  const token = bearerToken(req);
  if (!token) {
    return transportError("UNAUTHENTICATED", "Sesi tidak valid.", 401);
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return transportError("VALIDATION_ERROR", "Body JSON tidak valid.", 400);
  }

  if (!isRecord(body) || !Array.isArray(body.rows)) {
    return transportError("VALIDATION_ERROR", "Daftar akun wajib diisi.", 400);
  }
  if (body.rows.length < 1 || body.rows.length > MAX_ROWS) {
    return transportError(
      "VALIDATION_ERROR",
      `Impor harus berisi 1-${MAX_ROWS} akun.`,
      400,
    );
  }

  const admin = serviceClient();

  const { data: callerData, error: callerError } = await admin.auth.getUser(
    token,
  );
  const caller = callerData.user;
  if (callerError || !caller) {
    return transportError("UNAUTHENTICATED", "Sesi tidak valid.", 401);
  }

  const { data: callerProfile, error: profileError } = await admin
    .from("profiles")
    .select("role, is_active")
    .eq("id", caller.id)
    .maybeSingle();

  if (profileError) {
    return transportError("INTERNAL_ERROR", "Gagal memeriksa otorisasi.", 500);
  }
  if (!callerProfile || callerProfile.role !== "admin" || !callerProfile.is_active) {
    return transportError("FORBIDDEN", "Hanya admin yang dapat membuat akun.", 403);
  }

  const failed: FailedRow[] = [];
  const seen = new Set<string>();
  const ready: Array<{ rowNumber: number; input: InputRow }> = [];

  for (const [index, value] of body.rows.entries()) {
    const row = readRow(value);
    const rowNumber = index + 1;

    if (!row) {
      failed.push({ row: rowNumber, email: "", reason: "Format baris tidak valid." });
      continue;
    }
    if (row.full_name.length < 2 || row.full_name.length > 160) {
      failed.push({
        row: rowNumber,
        email: row.email,
        reason: "Nama lengkap harus 2-160 karakter.",
      });
      continue;
    }
    if (!EMAIL_PATTERN.test(row.email) || row.email.length > 254) {
      failed.push({ row: rowNumber, email: row.email, reason: "Email tidak valid." });
      continue;
    }
    if (!STAFF_ROLES.has(row.role)) {
      failed.push({
        row: rowNumber,
        email: row.email,
        reason: "Role harus admin, petugas_tu, atau wali_kelas.",
      });
      continue;
    }
    if (seen.has(row.email)) {
      failed.push({
        row: rowNumber,
        email: row.email,
        reason: "Email duplikat di file.",
      });
      continue;
    }
    seen.add(row.email);

    ready.push({ rowNumber, input: row });
  }

  const outcomes = await mapWithConcurrency<{ rowNumber: number; input: InputRow }, RowOutcome>(
    ready,
    ROW_CONCURRENCY,
    async ({ rowNumber, input: row }) => {
      const password = generatePassword();
      const { data: created, error: createError } = await admin.auth.admin.createUser({
        email: row.email,
        password,
        email_confirm: true,
        user_metadata: { full_name: row.full_name },
        app_metadata: { presisi7_role: row.role },
      });

      if (createError || !created.user) {
        const message = createError?.message?.toLowerCase() ?? "";
        return {
          failed: {
            row: rowNumber,
            email: row.email,
            reason: message.includes("already") || message.includes("exists")
              ? "Email sudah terdaftar."
              : "Akun gagal dibuat.",
          },
        };
      }

      const userId = created.user.id;
      const { error: insertError } = await admin.from("profiles").insert({
        id: userId,
        full_name: row.full_name,
        role: row.role,
        is_active: true,
        must_change_password: true,
      });

      if (insertError) {
        await admin.auth.admin.deleteUser(userId);
        return {
          failed: {
            row: rowNumber,
            email: row.email,
            reason: "Profil gagal dibuat.",
          },
        };
      }

      return {
        created: {
          user_id: userId,
          email: row.email,
          full_name: row.full_name,
          role: row.role,
          temporary_password: password,
        },
      };
    },
  );

  const created: CreatedRow[] = [];
  for (const outcome of outcomes) {
    if (outcome.created) created.push(outcome.created);
    if (outcome.failed) failed.push(outcome.failed);
  }
  failed.sort((a, b) => a.row - b.row);

  const correlationId = crypto.randomUUID();
  const auditRows = created.map((row) => ({
    actor_id: caller.id,
    actor_role_snapshot: "admin",
    action: "user.create",
    table_name: "profiles",
    record_id: row.user_id,
    new_data: {
      email: row.email,
      full_name: row.full_name,
      role: row.role,
    },
    correlation_id: crypto.randomUUID(),
  }));

  if (auditRows.length > 0) {
    const { error: auditError } = await admin.from("audit_logs").insert(auditRows);
    if (auditError) {
      const userIds = created.map((row) => row.user_id);
      await admin.from("profiles").delete().in("id", userIds);
      await mapWithConcurrency(userIds, ROW_CONCURRENCY, (userId) =>
        admin.auth.admin.deleteUser(userId),
      );
      return transportError("INTERNAL_ERROR", "Audit akun gagal dibuat.", 500);
    }
  }

  return json(
    {
      success: true,
      code: created.length > 0 ? "MASTER_ACCOUNTS_CREATED" : "MASTER_ACCOUNTS_FAILED",
      message: created.length > 0
        ? "Akun master selesai diproses."
        : "Tidak ada akun master yang berhasil dibuat.",
      data: {
        created,
        failed,
        created_count: created.length,
        failed_count: failed.length,
      },
      correlation_id: correlationId,
    },
    200,
  );
});
