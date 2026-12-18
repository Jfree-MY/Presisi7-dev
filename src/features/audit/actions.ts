import type { AuditLogRow } from "./queries";

export const auditActionLabels: Record<string, string> = {
  "user.create": "Akun dibuat",
  "user.delete": "Akun dihapus",
  "user.password_reset": "Password direset",
  "user.activate": "Akun diaktifkan",
  "user.deactivate": "Akun dinonaktifkan",
  "student.account_import": "Impor akun siswa",
  "student.create": "Siswa dibuat",
  "student.update": "Siswa diperbarui",
  "student.delete_bulk": "Siswa dihapus",
  "student.purge": "Data siswa dibersihkan",
  "student.enroll_bulk": "Siswa dimasukkan ke kelas",
  "class.create": "Kelas dibuat",
  "class.update": "Kelas diperbarui",
  "class.delete": "Kelas dihapus",
  "class.remove_students": "Siswa dikeluarkan dari kelas",
  "academic_year.create": "Tahun ajaran dibuat",
  "academic_year.activate": "Tahun ajaran diaktifkan",
  "attendance.check_in": "Scan masuk",
  "attendance.check_out": "Scan pulang",
  "attendance.manual": "Absensi manual",
  "attendance.manual_entry": "Absensi manual",
  "attendance.correct": "Koreksi absensi",
  "attendance.correction": "Koreksi absensi",
  "attendance.bolos": "Penetapan bolos",
  "attendance.auto_alpa": "Alpa otomatis",
  "attendance.delete_range": "Data kehadiran dihapus",
  "attendance_request.submit": "Pengajuan izin/sakit",
  "attendance_request.review": "Review pengajuan",
  "attendance_request.delete_range": "Riwayat pengajuan dihapus",
  "qr_token.issue": "QR diterbitkan",
  "qr_token.revoke": "QR dicabut",
  "device.pairing_created": "Kode pairing dibuat",
  "device.paired": "Perangkat dipasangkan",
  "device.revoked": "Perangkat dicabut",
  "device.secret_rotated": "Secret perangkat dirotasi",
  "schedule.save": "Jadwal disimpan",
  "calendar.weekend_generate": "Hari akhir pekan dibuat",
  "calendar.weekend_remove": "Hari akhir pekan dihapus",
  "calendar.holiday_save": "Hari libur disimpan",
  "calendar.delete": "Entri kalender dihapus",
  "school_settings.update": "Pengaturan sekolah diperbarui",
};

export type AuditActionGroup = {
  label: string;
  actions: string[];
};

export const auditActionGroups: AuditActionGroup[] = [
  {
    label: "Akun",
    actions: [
      "user.create",
      "user.password_reset",
      "user.activate",
      "user.deactivate",
      "user.delete",
      "student.account_import",
    ],
  },
  {
    label: "Kelas & siswa",
    actions: [
      "class.create",
      "class.update",
      "class.delete",
      "class.remove_students",
      "student.enroll_bulk",
      "student.create",
      "student.update",
      "student.delete_bulk",
      "student.purge",
      "academic_year.create",
      "academic_year.activate",
    ],
  },
  {
    label: "Kehadiran & pengajuan",
    actions: [
      "attendance.check_in",
      "attendance.check_out",
      "attendance.manual",
      "attendance.manual_entry",
      "attendance.correct",
      "attendance.correction",
      "attendance.bolos",
      "attendance.auto_alpa",
      "attendance.delete_range",
      "attendance_request.submit",
      "attendance_request.review",
      "attendance_request.delete_range",
    ],
  },
  {
    label: "QR & perangkat",
    actions: [
      "qr_token.issue",
      "qr_token.revoke",
      "device.pairing_created",
      "device.paired",
      "device.revoked",
      "device.secret_rotated",
    ],
  },
  {
    label: "Jadwal & kalender",
    actions: [
      "schedule.save",
      "calendar.weekend_generate",
      "calendar.weekend_remove",
      "calendar.holiday_save",
      "calendar.delete",
    ],
  },
  {
    label: "Sistem",
    actions: ["school_settings.update"],
  },
];

const tableLabels: Record<string, string> = {
  profiles: "Profil akun",
  students: "Data siswa",
  classes: "Kelas",
  student_enrollments: "Keanggotaan kelas",
  attendance: "Kehadiran",
  attendance_requests: "Pengajuan",
  qr_tokens: "Kartu QR",
  devices: "Perangkat",
  schedules: "Jadwal",
  school_calendar: "Kalender",
  academic_years: "Tahun ajaran",
  audit_logs: "Audit",
};

export function auditActionLabel(action: string): string {
  return auditActionLabels[action] ?? action.replace(/\./g, " · ");
}

export function auditTableLabel(table: string): string {
  return tableLabels[table] ?? table.replace(/_/g, " ");
}

function titleCase(key: string): string {
  return key
    .split("_")
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}

function formatValue(value: unknown): string | null {
  if (typeof value === "boolean") return value ? "Ya" : "Tidak";
  if (typeof value === "number") return String(value);
  if (typeof value === "string") {
    if (value.length === 0) return null;
    if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value)) return null;
    if (/^\d{4}-\d{2}-\d{2}T/.test(value)) return null;
    return value;
  }
  return null;
}

export function auditSummary(log: AuditLogRow): string {
  const data = log.new_data ?? log.old_data;
  if (!data || typeof data !== "object") return log.reason ?? "-";

  const parts: string[] = [];

  if (typeof data.enrolled_count === "number") parts.push(`${data.enrolled_count} siswa masuk`);
  if (typeof data.updated_count === "number" && data.updated_count > 0) {
    parts.push(`${data.updated_count} siswa diperbarui`);
  }
  if (typeof data.skipped_count === "number" && data.skipped_count > 0) {
    parts.push(`${data.skipped_count} dilewati`);
  }
  if (typeof data.removed_count === "number") parts.push(`${data.removed_count} siswa keluar`);
  if (typeof data.revoked_count === "number") parts.push(`${data.revoked_count} QR dicabut`);
  if (typeof data.attendance === "number" && typeof data.attendance_events === "number") {
    parts.push(`${data.attendance} catatan dihapus`);
    parts.push(`${data.attendance_events} riwayat scan`);
    if (typeof data.start_date === "string" && typeof data.end_date === "string") {
      parts.push(`${data.start_date} s.d. ${data.end_date}`);
    }
  }
  if (typeof data.requests === "number" && typeof data.attendance_detached === "number") {
    parts.push(`${data.requests} pengajuan dihapus`);
    if (typeof data.attachments === "number" && data.attachments > 0) {
      parts.push(`${data.attachments} lampiran`);
    }
    if (data.attendance_detached > 0) {
      parts.push(`${data.attendance_detached} tautan kehadiran dilepas`);
    }
    if (typeof data.start_date === "string" && typeof data.end_date === "string") {
      parts.push(`${data.start_date} s.d. ${data.end_date}`);
    }
  }

  if (parts.length === 0) {
    const preferred = ["full_name", "name", "role", "is_active", "grade_level", "count", "total"];
    for (const key of preferred) {
      if (!(key in data)) continue;
      const formatted = formatValue(data[key]);
      if (formatted === null) continue;
      if (key === "full_name" || key === "name" || key === "role") {
        parts.push(formatted);
      } else if (key === "is_active") {
        parts.push(formatted === "Ya" ? "Aktif" : "Nonaktif");
      } else if (key === "grade_level") {
        parts.push(`Tingkat: ${formatted}`);
      } else {
        parts.push(`${titleCase(key)}: ${formatted}`);
      }
    }
  }

  if (parts.length === 0) {
    for (const [key, value] of Object.entries(data)) {
      if (parts.length >= 3) break;
      if (key.endsWith("_id") || key.includes("password") || key.includes("token")) continue;
      const formatted = formatValue(value);
      if (formatted === null) continue;
      parts.push(`${titleCase(key)}: ${formatted}`);
    }
  }

  if (log.reason) parts.push(log.reason);
  return parts.length > 0 ? parts.join(" · ") : "-";
}
