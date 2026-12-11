import {
  isRecord,
  json,
  preflight,
  transportError,
} from "../_shared/http.ts";
import { bearerToken, serviceClient } from "../_shared/supabase.ts";
import { checkPasswordBreach, passwordPolicyError } from "../_shared/password.ts";

const INTERNAL_AUTH_DOMAIN = "auth.presisi7.invalid";
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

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
    return transportError("FORBIDDEN", "Hanya admin yang dapat mengubah akun.", 403);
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
  const fullName = typeof body.full_name === "string" ? body.full_name.trim() : "";

  if (fullName.length < 2 || fullName.length > 160) {
    return transportError("VALIDATION_ERROR", "Nama lengkap harus 2-160 karakter.", 400);
  }

  if (action === "update_master") {
    if (target.role === "siswa") {
      return transportError("VALIDATION_ERROR", "Akun siswa harus memakai form siswa.", 400);
    }

    const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
    if (!EMAIL_PATTERN.test(email) || email.length > 254) {
      return transportError("VALIDATION_ERROR", "Email tidak valid.", 400);
    }

    const { data: oldUser } = await admin.auth.admin.getUserById(userId);
    const oldEmail = oldUser.user?.email ?? "";

    const { error: authError } = await admin.auth.admin.updateUserById(userId, {
      email,
      email_confirm: true,
      user_metadata: { full_name: fullName },
    });
    if (authError) {
      const message = authError.message.toLowerCase();
      return transportError(
        message.includes("already") || message.includes("exists") ? "CONFLICT" : "INTERNAL_ERROR",
        message.includes("already") || message.includes("exists")
          ? "Email sudah dipakai akun lain."
          : "Email akun gagal diubah.",
        message.includes("already") || message.includes("exists") ? 409 : 500,
      );
    }

    const { error: profileError } = await admin
      .from("profiles")
      .update({ full_name: fullName })
      .eq("id", userId);

    if (profileError) {
      if (oldEmail) {
        await admin.auth.admin.updateUserById(userId, { email: oldEmail, email_confirm: true });
      }
      return transportError("INTERNAL_ERROR", "Profil gagal diperbarui.", 500);
    }

    await admin.from("audit_logs").insert({
      actor_id: caller.id,
      actor_role_snapshot: "admin",
      action: "user.update",
      table_name: "profiles",
      record_id: userId,
      new_data: { full_name: fullName, email, role: target.role },
      correlation_id: correlationId,
    });

    return json({
      success: true,
      code: "MASTER_ACCOUNT_UPDATED",
      message: "Akun master berhasil diperbarui.",
      data: { id: userId, full_name: fullName, email, role: target.role },
      correlation_id: correlationId,
    });
  }

  if (action === "update_student") {
    if (target.role !== "siswa") {
      return transportError("VALIDATION_ERROR", "Akun ini bukan akun siswa.", 400);
    }

    const nis = typeof body.nis === "string" ? body.nis.trim() : "";
    if (nis.length < 1 || nis.length > 40) {
      return transportError("VALIDATION_ERROR", "NIS harus 1-40 karakter.", 400);
    }

    const password = typeof body.password === "string" ? body.password : "";
    if (password.length > 0) {
      const policyMessage = passwordPolicyError(password, { nis, fullName });
      if (policyMessage) {
        return transportError("VALIDATION_ERROR", policyMessage, 400);
      }
      const breach = await checkPasswordBreach(password);
      if (breach.breached) {
        return transportError(
          "VALIDATION_ERROR",
          "Kata sandi pernah muncul dalam kebocoran data. Gunakan kata sandi lain.",
          400,
        );
      }
    }

    const { data: student, error: studentError } = await admin
      .from("students")
      .select("id, nis, full_name, user_id")
      .eq("user_id", userId)
      .maybeSingle<{ id: string; nis: string; full_name: string; user_id: string | null }>();

    if (studentError) {
      return transportError("INTERNAL_ERROR", "Gagal memuat data siswa.", 500);
    }
    if (!student) {
      return transportError("NOT_FOUND", "Data siswa untuk akun ini tidak ditemukan.", 404);
    }

    const { data: duplicate } = await admin
      .from("students")
      .select("id")
      .ilike("nis", nis)
      .neq("id", student.id)
      .maybeSingle();
    if (duplicate) {
      return transportError("CONFLICT", "NIS sudah dipakai siswa lain.", 409);
    }

    const { data: oldUser } = await admin.auth.admin.getUserById(userId);
    const oldEmail = oldUser.user?.email ?? "";
    const alias = await deriveStudentAuthAlias(nis);

    const { error: authError } = await admin.auth.admin.updateUserById(userId, {
      email: alias,
      email_confirm: true,
      user_metadata: { full_name: fullName },
      ...(password ? { password } : {}),
    });
    if (authError) {
      return transportError("INTERNAL_ERROR", "Alias login siswa gagal diperbarui.", 500);
    }

    const { error: studentUpdateError } = await admin
      .from("students")
      .update({ nis, full_name: fullName })
      .eq("id", student.id);

    if (studentUpdateError) {
      if (oldEmail) {
        await admin.auth.admin.updateUserById(userId, { email: oldEmail, email_confirm: true });
      }
      return transportError(
        studentUpdateError.code === "23505" ? "CONFLICT" : "INTERNAL_ERROR",
        studentUpdateError.code === "23505"
          ? "NIS sudah dipakai siswa lain."
          : "Data siswa gagal diperbarui.",
        studentUpdateError.code === "23505" ? 409 : 500,
      );
    }

    const { error: profileError } = await admin
      .from("profiles")
      .update({
        full_name: fullName,
        ...(password ? { must_change_password: true } : {}),
      })
      .eq("id", userId);
    if (profileError) {
      return transportError("INTERNAL_ERROR", "Profil siswa gagal diperbarui.", 500);
    }

    await admin.from("audit_logs").insert({
      actor_id: caller.id,
      actor_role_snapshot: "admin",
      action: "student.update",
      table_name: "students",
      record_id: student.id,
      old_data: { nis: student.nis, full_name: student.full_name },
      new_data: { nis, full_name: fullName, user_id: userId, password_changed: password.length > 0 },
      correlation_id: correlationId,
    });

    return json({
      success: true,
      code: "STUDENT_ACCOUNT_UPDATED",
      message: "Akun siswa berhasil diperbarui.",
      data: { id: student.id, nis, full_name: fullName, password_changed: password.length > 0 },
      correlation_id: correlationId,
    });
  }

  return transportError("VALIDATION_ERROR", "Aksi akun tidak valid.", 400);
});
