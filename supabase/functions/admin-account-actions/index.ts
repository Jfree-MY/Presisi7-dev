import {
  isRecord,
  json,
  preflight,
  transportError,
} from "../_shared/http.ts";
import { bearerToken, serviceClient } from "../_shared/supabase.ts";

const BAN_DURATION = "876000h";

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

  const action = typeof body.action === "string" ? body.action : "";
  const userId = typeof body.user_id === "string" ? body.user_id.trim() : "";
  if (!userId) {
    return transportError("VALIDATION_ERROR", "Akun wajib dipilih.", 400);
  }
  if (action !== "reset_password" && action !== "set_active") {
    return transportError("VALIDATION_ERROR", "Aksi akun tidak valid.", 400);
  }

  const admin = serviceClient();

  const { data: callerData, error: callerError } = await admin.auth.getUser(token);
  const caller = callerData.user;
  if (callerError || !caller) {
    return transportError("UNAUTHENTICATED", "Sesi tidak valid.", 401);
  }

  const { data: callerProfile, error: callerProfileError } = await admin
    .from("profiles")
    .select("role, is_active")
    .eq("id", caller.id)
    .maybeSingle();

  if (callerProfileError) {
    return transportError("INTERNAL_ERROR", "Gagal memeriksa otorisasi.", 500);
  }
  if (!callerProfile || callerProfile.role !== "admin" || !callerProfile.is_active) {
    return transportError("FORBIDDEN", "Hanya admin yang dapat mengelola akun.", 403);
  }

  const { data: target, error: targetError } = await admin
    .from("profiles")
    .select("id, full_name, role, is_active")
    .eq("id", userId)
    .maybeSingle<{
      id: string;
      full_name: string;
      role: string;
      is_active: boolean;
    }>();

  if (targetError) {
    return transportError("INTERNAL_ERROR", "Gagal memuat akun.", 500);
  }
  if (!target) {
    return transportError("NOT_FOUND", "Akun tidak ditemukan.", 404);
  }

  const correlationId = crypto.randomUUID();

  if (action === "reset_password") {
    const password = generatePassword();
    const { error: resetError } = await admin.auth.admin.updateUserById(userId, {
      password,
    });
    if (resetError) {
      return transportError("INTERNAL_ERROR", "Password gagal direset.", 500);
    }

    const { error: flagError } = await admin
      .from("profiles")
      .update({ must_change_password: true })
      .eq("id", userId);
    if (flagError) {
      return transportError("INTERNAL_ERROR", "Status password sementara gagal disimpan.", 500);
    }

    await admin.from("audit_logs").insert({
      actor_id: caller.id,
      actor_role_snapshot: "admin",
      action: "user.password_reset",
      table_name: "profiles",
      record_id: userId,
      new_data: { role: target.role, full_name: target.full_name },
      correlation_id: correlationId,
    });

    const { data: authUser } = await admin.auth.admin.getUserById(userId);

    return json({
      success: true,
      code: "PASSWORD_RESET",
      message: "Password sementara dibuat. Tampilkan satu kali ke pengguna.",
      data: {
        user_id: userId,
        full_name: target.full_name,
        role: target.role,
        email: authUser.user?.email ?? "",
        temporary_password: password,
        password_shown_once: true,
      },
      correlation_id: correlationId,
    });
  }

  const isActive = body.is_active === true;
  if (isActive === target.is_active) {
    return json({
      success: true,
      code: "ACCOUNT_UNCHANGED",
      message: isActive ? "Akun sudah aktif." : "Akun sudah nonaktif.",
      data: { user_id: userId, is_active: isActive },
      correlation_id: correlationId,
    });
  }
  if (!isActive && userId === caller.id) {
    return transportError("FORBIDDEN", "Admin tidak dapat menonaktifkan akunnya sendiri.", 403);
  }

  const { error: updateError } = await admin
    .from("profiles")
    .update({ is_active: isActive })
    .eq("id", userId);

  if (updateError) {
    return transportError("INTERNAL_ERROR", "Status akun gagal diubah.", 500);
  }

  await admin.from("audit_logs").insert({
    actor_id: caller.id,
    actor_role_snapshot: "admin",
    action: isActive ? "user.activate" : "user.deactivate",
    table_name: "profiles",
    record_id: userId,
    old_data: { is_active: target.is_active },
    new_data: { is_active: isActive, role: target.role, full_name: target.full_name },
    correlation_id: correlationId,
  });

  const banRequest = admin.auth.admin
    .updateUserById(userId, { ban_duration: isActive ? "none" : BAN_DURATION })
    .then(({ error }) => {
      if (error) console.error("Gagal memperbarui status login:", error.message);
    })
    .catch((error) => {
      console.error("Gagal memperbarui status login:", error);
    });

  const runtime = (globalThis as {
    EdgeRuntime?: { waitUntil: (promise: Promise<unknown>) => void };
  }).EdgeRuntime;
  if (runtime?.waitUntil) runtime.waitUntil(banRequest);
  else void banRequest;

  return json({
    success: true,
    code: isActive ? "ACCOUNT_ACTIVATED" : "ACCOUNT_DEACTIVATED",
    message: isActive ? "Akun diaktifkan kembali." : "Akun dinonaktifkan dan tidak dapat login.",
    data: { user_id: userId, is_active: isActive },
    correlation_id: correlationId,
  });
});
