import { describe, expect, it } from "vitest";
import { auditActionLabel, auditSummary, auditTableLabel } from "./actions";
import type { AuditLogRow } from "./queries";

function log(overrides: Partial<AuditLogRow>): AuditLogRow {
  return {
    id: "log-1",
    actor_id: "actor-1",
    actor_name: "Admin",
    actor_role_snapshot: "admin",
    action: "user.password_reset",
    table_name: "profiles",
    record_id: "record-1",
    old_data: null,
    new_data: null,
    reason: null,
    correlation_id: "correlation-1",
    created_at: "2026-12-10T08:00:00.000Z",
    ...overrides,
  };
}

describe("auditSummary", () => {
  it("summarizes account actions from new data", () => {
    expect(
      auditSummary(
        log({
          action: "user.password_reset",
          new_data: { full_name: "Siswa 1", role: "siswa" },
        }),
      ),
    ).toBe("Siswa 1 · siswa");
  });

  it("summarizes class creation", () => {
    expect(
      auditSummary(
        log({
          action: "class.create",
          table_name: "classes",
          new_data: { name: "X TKJ 1", grade_level: 10, academic_year_id: "uuid" },
        }),
      ),
    ).toBe("X TKJ 1 · Tingkat: 10");
  });

  it("summarizes enrollment counts", () => {
    expect(
      auditSummary(
        log({
          action: "student.enroll_bulk",
          table_name: "student_enrollments",
          new_data: { enrolled_count: 2, updated_count: 0, skipped_count: 1 },
        }),
      ),
    ).toBe("2 siswa masuk · 1 dilewati");
  });

  it("summarizes deleted attendance range", () => {
    expect(
      auditSummary(
        log({
          action: "attendance.delete_range",
          table_name: "attendance",
          new_data: {
            attendance: 3,
            attendance_events: 2,
            start_date: "2026-12-17",
            end_date: "2026-12-18",
          },
        }),
      ),
    ).toBe("3 catatan dihapus · 2 riwayat scan · 2026-12-17 s.d. 2026-12-18");
  });

  it("summarizes deleted request range", () => {
    expect(
      auditSummary(
        log({
          action: "attendance_request.delete_range",
          table_name: "attendance_requests",
          new_data: {
            requests: 2,
            attachments: 1,
            attendance_detached: 1,
            start_date: "2031-02-10",
            end_date: "2031-02-12",
          },
        }),
      ),
    ).toBe(
      "2 pengajuan dihapus · 1 lampiran · 1 tautan kehadiran dilepas · 2031-02-10 s.d. 2031-02-12",
    );
  });

  it("falls back to the reason when there is no data", () => {
    expect(auditSummary(log({ new_data: null, old_data: null, reason: "Koreksi manual" }))).toBe("Koreksi manual");
  });
});

describe("audit labels", () => {
  it("maps known actions and tables", () => {
    expect(auditActionLabel("user.activate")).toBe("Akun diaktifkan");
    expect(auditActionLabel("attendance.manual_entry")).toBe("Absensi manual");
    expect(auditActionLabel("attendance.correction")).toBe("Koreksi absensi");
    expect(auditActionLabel("school_settings.update")).toBe("Pengaturan sekolah diperbarui");
    expect(auditActionLabel("custom.unknown")).toBe("custom · unknown");
    expect(auditTableLabel("student_enrollments")).toBe("Keanggotaan kelas");
    expect(auditTableLabel("custom_table")).toBe("custom table");
  });
});
