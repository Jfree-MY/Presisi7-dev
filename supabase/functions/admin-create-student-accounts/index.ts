import {
  isRecord,
  json,
  preflight,
  transportError,
} from "../_shared/http.ts";
import { bearerToken, serviceClient } from "../_shared/supabase.ts";
import { passwordPolicyError } from "../_shared/password.ts";
import { mapWithConcurrency } from "../_shared/concurrency.ts";

const INTERNAL_AUTH_DOMAIN = "auth.presisi7.invalid";
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MAX_ROWS = 100;
const ROW_CONCURRENCY = 4;

type StudentRow = {
  id: string;
  nis: string;
  full_name: string;
  user_id: string | null;
};

type InputRow = {
  nis: string;
  full_name: string;
  password: string;
  gender: string;
};

type PreparedRow = {
  rowNumber: number;
  input: InputRow;
  existing: StudentRow | null;
  email: string;
};

type CreatedRow = {
  student_id: string;
  nis: string;
  full_name: string;
  user_id: string;
};

type FailedRow = {
  row: number;
  nis: string;
  reason: string;
};

type RowOutcome =
  | { created: CreatedRow; failed?: undefined }
  | { created?: undefined; failed: FailedRow };

async function deriveStudentAuthAlias(nis: string): Promise<string> {
  const normalized = nis.trim().toLowerCase();
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(normalized),
  );
  const hash = Array.from(new Uint8Array(digest), (byte) =>
    byte.toString(16).padStart(2, "0")
  ).join("");
  return `s-${hash}@${INTERNAL_AUTH_DOMAIN}`;
}

function readRow(value: unknown): InputRow | null {
  if (!isRecord(value)) return null;
  return {
    nis: typeof value.nis === "string" ? value.nis.trim() : "",
    full_name: typeof value.full_name === "string"
      ? value.full_name.trim()
      : "",
    password: typeof value.password === "string" ? value.password : "",
    gender: typeof value.gender === "string"
      ? value.gender.trim().toUpperCase()
      : "",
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
    return transportError("VALIDATION_ERROR", "Daftar akun siswa wajib diisi.", 400);
  }
  if (body.rows.length < 1 || body.rows.length > MAX_ROWS) {
    return transportError(
      "VALIDATION_ERROR",
      `Impor harus berisi 1-${MAX_ROWS} akun siswa.`,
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
    return transportError("FORBIDDEN", "Hanya admin yang dapat membuat akun siswa.", 403);
  }

  const created: CreatedRow[] = [];
  const failed: FailedRow[] = [];
  const seen = new Set<string>();
  const basicRows: Array<{ rowNumber: number; input: InputRow }> = [];

  for (const [index, value] of body.rows.entries()) {
    const row = readRow(value);
    const rowNumber = index + 1;

    if (!row) {
      failed.push({ row: rowNumber, nis: "", reason: "Format baris tidak valid." });
      continue;
    }
    if (row.nis.length < 1 || row.nis.length > 40) {
      failed.push({ row: rowNumber, nis: row.nis, reason: "NIS harus 1-40 karakter." });
      continue;
    }
    const normalizedNis = row.nis.toLowerCase();
    if (seen.has(normalizedNis)) {
      failed.push({ row: rowNumber, nis: row.nis, reason: "NIS duplikat di file." });
      continue;
    }
    seen.add(normalizedNis);

    const policyMessage = passwordPolicyError(row.password, {
      nis: row.nis,
      fullName: row.full_name,
    });
    if (policyMessage) {
      failed.push({ row: rowNumber, nis: row.nis, reason: policyMessage });
      continue;
    }
    if (row.gender && row.gender !== "L" && row.gender !== "P") {
      failed.push({ row: rowNumber, nis: row.nis, reason: "Jenis kelamin harus L atau P." });
      continue;
    }

    basicRows.push({ rowNumber, input: row });
  }

  const existingByNis = new Map<string, StudentRow>();
  if (basicRows.length > 0) {
    const nisValues = [...new Set(basicRows.map((item) => item.input.nis))];
    const { data: existingRows, error: studentError } = await admin
      .from("students")
      .select("id, nis, full_name, user_id")
      .in("nis", nisValues)
      .returns<StudentRow[]>();

    if (studentError) {
      return transportError("INTERNAL_ERROR", "Gagal memeriksa data siswa.", 500);
    }
    for (const row of existingRows ?? []) {
      if (!existingByNis.has(row.nis)) existingByNis.set(row.nis, row);
    }
  }

  const ready: PreparedRow[] = [];
  for (const item of basicRows) {
    const { rowNumber, input: row } = item;
    const existing = existingByNis.get(row.nis) ?? null;

    if (existing?.user_id) {
      failed.push({ row: rowNumber, nis: row.nis, reason: "Siswa sudah memiliki akun login." });
      continue;
    }
    if (!existing && (row.full_name.length < 2 || row.full_name.length > 160)) {
      failed.push({ row: rowNumber, nis: row.nis, reason: "Nama siswa baru harus 2-160 karakter." });
      continue;
    }

    const email = await deriveStudentAuthAlias(row.nis);
    if (!EMAIL_PATTERN.test(email)) {
      failed.push({ row: rowNumber, nis: row.nis, reason: "Alias login siswa tidak valid." });
      continue;
    }

    ready.push({ rowNumber, input: row, existing, email });
  }

  const outcomes = await mapWithConcurrency<PreparedRow, RowOutcome>(
    ready,
    ROW_CONCURRENCY,
    async ({ rowNumber, input: row, existing, email }) => {
      const fullName = existing?.full_name ?? row.full_name;

      const { data: authUser, error: createError } = await admin.auth.admin
        .createUser({
          email,
          password: row.password,
          email_confirm: true,
          user_metadata: { full_name: fullName },
          app_metadata: { presisi7_role: "siswa" },
        });

      if (createError || !authUser.user) {
        const message = createError?.message?.toLowerCase() ?? "";
        return {
          failed: {
            row: rowNumber,
            nis: row.nis,
            reason: message.includes("already") || message.includes("exists")
              ? "Akun login untuk NIS ini sudah terdaftar."
              : "Akun login gagal dibuat.",
          },
        };
      }

      const userId = authUser.user.id;

      const { error: insertProfileError } = await admin.from("profiles").insert({
        id: userId,
        full_name: fullName,
        role: "siswa",
        is_active: true,
        must_change_password: true,
      });

      if (insertProfileError) {
        await admin.auth.admin.deleteUser(userId);
        return {
          failed: {
            row: rowNumber,
            nis: row.nis,
            reason: "Profil siswa gagal dibuat.",
          },
        };
      }

      let studentId = existing?.id ?? "";

      if (existing) {
        const { error: linkError } = await admin
          .from("students")
          .update({ user_id: userId })
          .eq("id", existing.id);
        if (linkError) {
          await admin.from("profiles").delete().eq("id", userId);
          await admin.auth.admin.deleteUser(userId);
          return {
            failed: {
              row: rowNumber,
              nis: row.nis,
              reason: "Akun gagal dihubungkan ke data siswa.",
            },
          };
        }
      } else {
        const { data: inserted, error: insertStudentError } = await admin
          .from("students")
          .insert({
            nis: row.nis,
            full_name: row.full_name,
            gender: row.gender || null,
            user_id: userId,
          })
          .select("id")
          .single<{ id: string }>();

        if (insertStudentError || !inserted) {
          await admin.from("profiles").delete().eq("id", userId);
          await admin.auth.admin.deleteUser(userId);
          return {
            failed: {
              row: rowNumber,
              nis: row.nis,
              reason: "Data siswa gagal disimpan.",
            },
          };
        }
        studentId = inserted.id;
      }

      return {
        created: {
          student_id: studentId,
          nis: row.nis,
          full_name: fullName,
          user_id: userId,
        },
      };
    },
  );

  for (const outcome of outcomes) {
    if (outcome.created) created.push(outcome.created);
    if (outcome.failed) failed.push(outcome.failed);
  }
  failed.sort((a, b) => a.row - b.row);

  const correlationId = crypto.randomUUID();

  if (created.length > 0) {
    await admin.from("audit_logs").insert({
      actor_id: caller.id,
      actor_role_snapshot: "admin",
      action: "student.account_import",
      table_name: "students",
      new_data: {
        created_count: created.length,
        failed_count: failed.length,
        created: created.map((row) => ({ nis: row.nis, student_id: row.student_id })),
      },
      correlation_id: correlationId,
    });
  }

  return json(
    {
      success: true,
      code: created.length > 0 ? "STUDENT_ACCOUNTS_CREATED" : "STUDENT_ACCOUNTS_FAILED",
      message: created.length > 0
        ? "Akun siswa selesai diproses."
        : "Tidak ada akun siswa yang berhasil dibuat.",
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
