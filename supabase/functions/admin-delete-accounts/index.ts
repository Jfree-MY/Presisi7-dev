import {
  isRecord,
  json,
  preflight,
  transportError,
} from "../_shared/http.ts";
import { bearerToken, serviceClient } from "../_shared/supabase.ts";

const MAX_ACCOUNTS = 50;

type ProfileRow = {
  id: string;
  full_name: string;
  role: string;
  is_active: boolean;
  created_at: string;
  updated_at: string;
};

async function runPool<T>(
  items: T[],
  limit: number,
  worker: (item: T, index: number) => Promise<void>,
): Promise<void> {
  let next = 0;
  async function run() {
    while (true) {
      const index = next;
      next += 1;
      if (index >= items.length) return;
      await worker(items[index]!, index);
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, () => run()));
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
  if (!isRecord(body) || !Array.isArray(body.accounts)) {
    return transportError("VALIDATION_ERROR", "Daftar akun wajib diisi.", 400);
  }

  const ids = [...new Set(
    body.accounts
      .map((value) => isRecord(value) && typeof value.user_id === "string"
        ? value.user_id.trim()
        : "")
      .filter((value) => value.length > 0),
  )];

  if (ids.length < 1 || ids.length > MAX_ACCOUNTS) {
    return transportError(
      "VALIDATION_ERROR",
      `Pilih 1-${MAX_ACCOUNTS} akun per permintaan.`,
      400,
    );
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
    return transportError("FORBIDDEN", "Hanya admin yang dapat menghapus akun.", 403);
  }

  if (ids.includes(caller.id) && ids.length === 1) {
    return transportError("FORBIDDEN", "Admin tidak dapat menghapus akunnya sendiri.", 403);
  }

  const { data: profiles, error: profilesError } = await admin
    .from("profiles")
    .select("id, full_name, role, is_active, created_at, updated_at")
    .in("id", ids);

  if (profilesError) {
    return transportError("INTERNAL_ERROR", "Gagal memuat akun.", 500);
  }

  const profileById = new Map<string, ProfileRow>();
  for (const profile of (profiles ?? []) as ProfileRow[]) {
    profileById.set(profile.id, profile);
  }

  const deleted: Array<{ user_id: string; full_name: string; role: string }> = [];
  const failed: Array<{ user_id: string; reason: string }> = [];
  const correlationId = crypto.randomUUID();

  const studentIds = ids.filter((id) => profileById.get(id)?.role === "siswa");
  let blockedStudentIds = new Set<string>();

  if (studentIds.length > 0) {
    const { data: purgeData, error: purgeError } = await admin.rpc(
      "rpc_admin_purge_students",
      { p_user_ids: studentIds, p_actor_id: caller.id },
    );

    const purgePayload = purgeData as {
      success?: boolean;
      message?: string;
      data?: { attachment_paths?: string[] };
    } | null;

    if (purgeError || purgePayload?.success !== true) {
      blockedStudentIds = new Set(studentIds);
      for (const id of studentIds) {
        failed.push({
          user_id: id,
          reason: purgePayload?.message ?? "Gagal menghapus data siswa dan kartu QR.",
        });
      }
    } else {
      const paths = purgePayload.data?.attachment_paths ?? [];
      if (paths.length > 0) {
        const { error: storageError } = await admin.storage
          .from("leave-attachments")
          .remove(paths);
        if (storageError) {
          console.error("Gagal menghapus lampiran siswa:", storageError.message);
        }
      }
    }
  }

  await runPool(ids, 4, async (userId) => {
    if (userId === caller.id) {
      failed.push({ user_id: userId, reason: "Admin tidak dapat menghapus akunnya sendiri." });
      return;
    }
    if (blockedStudentIds.has(userId)) return;

    const profile = profileById.get(userId);
    if (!profile) {
      failed.push({ user_id: userId, reason: "Akun tidak ditemukan." });
      return;
    }

    const { error: profileDeleteError } = await admin
      .from("profiles")
      .delete()
      .eq("id", userId);

    if (profileDeleteError) {
      failed.push({ user_id: userId, reason: "Akun masih terhubung dengan data lain." });
      return;
    }

    const { error: authDeleteError } = await admin.auth.admin.deleteUser(userId);

    if (authDeleteError) {
      await admin.from("profiles").insert({
        id: profile.id,
        full_name: profile.full_name,
        role: profile.role,
        is_active: profile.is_active,
        created_at: profile.created_at,
        updated_at: profile.updated_at,
      });
      failed.push({ user_id: userId, reason: "Login akun gagal dihapus." });
      return;
    }

    deleted.push({
      user_id: userId,
      full_name: profile.full_name,
      role: profile.role,
    });

    await admin.from("audit_logs").insert({
      actor_id: caller.id,
      actor_role_snapshot: "admin",
      action: "user.delete",
      table_name: "profiles",
      record_id: userId,
      new_data: {
        full_name: profile.full_name,
        role: profile.role,
        was_active: profile.is_active,
      },
      correlation_id: correlationId,
    });
  });

  return json({
    success: true,
    code: deleted.length > 0 ? "ACCOUNTS_DELETED" : "ACCOUNTS_DELETE_FAILED",
    message: deleted.length > 0 ? "Penghapusan akun selesai." : "Tidak ada akun yang dihapus.",
    data: {
      deleted,
      failed,
      deleted_count: deleted.length,
      failed_count: failed.length,
    },
    correlation_id: correlationId,
  });
});
