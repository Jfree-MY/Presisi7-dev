import {
  isRecord,
  json,
  preflight,
  transportError,
} from "../_shared/http.ts";
import { bearerToken, serviceClient } from "../_shared/supabase.ts";

const STAFF_ROLES = new Set([
  "admin",
  "kepala_sekolah",
  "petugas_tu",
  "petugas_piket",
  "wali_kelas",
]);
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function generatePassword(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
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
  if (!isRecord(body)) {
    return transportError("VALIDATION_ERROR", "Body JSON tidak valid.", 400);
  }

  const fullName =
    typeof body.full_name === "string" ? body.full_name.trim() : "";
  const email =
    typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
  const role = typeof body.role === "string" ? body.role.trim() : "";

  if (fullName.length < 2 || fullName.length > 160) {
    return transportError(
      "VALIDATION_ERROR",
      "Nama lengkap harus 2-160 karakter.",
      400,
    );
  }
  if (!EMAIL_PATTERN.test(email) || email.length > 254) {
    return transportError("VALIDATION_ERROR", "Email tidak valid.", 400);
  }
  if (!STAFF_ROLES.has(role)) {
    return transportError("VALIDATION_ERROR", "Role tidak valid.", 400);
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

  const password = generatePassword();
  const { data: created, error: createError } = await admin.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    user_metadata: { full_name: fullName },
    app_metadata: { presisi7_role: role },
  });

  if (createError || !created.user) {
    const message = createError?.message?.toLowerCase() ?? "";
    if (message.includes("already") || message.includes("exists")) {
      return transportError("CONFLICT", "Email sudah terdaftar.", 409);
    }
    return transportError("INTERNAL_ERROR", "Akun gagal dibuat.", 500);
  }

  const userId = created.user.id;

  const { error: insertError } = await admin.from("profiles").insert({
    id: userId,
    full_name: fullName,
    role,
    is_active: true,
  });

  if (insertError) {
    await admin.auth.admin.deleteUser(userId);
    return transportError("INTERNAL_ERROR", "Profil gagal dibuat.", 500);
  }

  const correlationId = crypto.randomUUID();
  const { error: auditError } = await admin.from("audit_logs").insert({
    actor_id: caller.id,
    actor_role_snapshot: "admin",
    action: "user.create",
    table_name: "profiles",
    record_id: userId,
    new_data: { email, full_name: fullName, role },
    correlation_id: correlationId,
  });

  if (auditError) {
    await admin.from("profiles").delete().eq("id", userId);
    await admin.auth.admin.deleteUser(userId);
    return transportError("INTERNAL_ERROR", "Audit akun gagal dibuat.", 500);
  }

  return json(
    {
      success: true,
      code: "USER_CREATED",
      message:
        "Akun dibuat. Kata sandi sementara hanya ditampilkan sekali.",
      data: {
        user_id: userId,
        email,
        role,
        temporary_password: password,
        password_shown_once: true,
      },
      correlation_id: correlationId,
    },
    201,
  );
});
