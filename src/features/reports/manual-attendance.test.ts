import { describe, expect, it } from "vitest";
import {
  availableAttendanceStatuses,
  canManageAttendance,
  initialAttendanceStatus,
  isPiketBlocked,
  toJakartaTimestamp,
  validateManualAttendance,
} from "./manual-attendance";

describe("manual attendance access", () => {
  it("allows only admin, TU, and piket to manage attendance", () => {
    expect(canManageAttendance("admin")).toBe(true);
    expect(canManageAttendance("petugas_tu")).toBe(true);
    expect(canManageAttendance("petugas_piket")).toBe(true);
    expect(canManageAttendance("wali_kelas")).toBe(false);
    expect(canManageAttendance("kepala_sekolah")).toBe(false);
    expect(canManageAttendance("siswa")).toBe(false);
    expect(canManageAttendance(null)).toBe(false);
  });

  it("limits piket status choices", () => {
    expect(availableAttendanceStatuses("petugas_piket")).toEqual(["hadir", "terlambat", "bolos"]);
    expect(availableAttendanceStatuses("admin")).toContain("izin");
    expect(availableAttendanceStatuses("petugas_tu")).toContain("sakit");
  });

  it("defaults piket corrections of present records to bolos", () => {
    expect(initialAttendanceStatus("petugas_piket", "hadir")).toBe("bolos");
    expect(initialAttendanceStatus("petugas_piket", "terlambat")).toBe("bolos");
    expect(initialAttendanceStatus("petugas_piket", null)).toBe("hadir");
    expect(initialAttendanceStatus("petugas_piket", "izin")).toBe("izin");
    expect(initialAttendanceStatus("admin", "hadir")).toBe("hadir");
  });

  it("blocks piket outside today or on unsupported existing statuses", () => {
    expect(isPiketBlocked("admin", "2026-12-01", "2026-12-11", "izin")).toBe(false);
    expect(isPiketBlocked("petugas_piket", "2026-12-01", "2026-12-11", null)).toBe(true);
    expect(isPiketBlocked("petugas_piket", "2026-12-11", "2026-12-11", null)).toBe(false);
    expect(isPiketBlocked("petugas_piket", "2026-12-11", "2026-12-11", "hadir")).toBe(false);
    expect(isPiketBlocked("petugas_piket", "2026-12-11", "2026-12-11", "izin")).toBe(true);
  });
});

describe("manual attendance timestamps", () => {
  it("converts Jakarta local time to an ISO timestamp", () => {
    expect(toJakartaTimestamp("2026-12-01", "07:15")).toBe("2026-12-01T00:15:00.000Z");
    expect(toJakartaTimestamp("2026-12-01", "14:00")).toBe("2026-12-01T07:00:00.000Z");
  });

  it("returns undefined for incomplete input", () => {
    expect(toJakartaTimestamp("2026-12-01", "")).toBeUndefined();
    expect(toJakartaTimestamp("", "07:15")).toBeUndefined();
  });
});

describe("validateManualAttendance", () => {
  const base = {
    date: "2026-12-01",
    today: "2026-12-11",
    status: "hadir" as const,
    checkIn: "07:15",
    checkOut: "14:00",
    reason: "Koreksi data kehadiran",
  };

  it("accepts a valid correction", () => {
    expect(validateManualAttendance(base)).toBeNull();
  });

  it("requires a reason of at least five characters", () => {
    expect(validateManualAttendance({ ...base, reason: "abc" })).toBe(
      "Alasan minimal 5 karakter.",
    );
  });

  it("requires check-in on past dates for present statuses", () => {
    expect(validateManualAttendance({ ...base, checkIn: "" })).toBe(
      "Waktu masuk wajib diisi untuk tanggal lampau.",
    );
  });

  it("rejects checkout before check-in", () => {
    expect(validateManualAttendance({ ...base, checkOut: "06:00" })).toBe(
      "Waktu pulang tidak boleh lebih awal dari waktu masuk.",
    );
  });

  it("does not require times for izin, sakit, alpa, or bolos", () => {
    for (const status of ["izin", "sakit", "alpa", "bolos"] as const) {
      expect(
        validateManualAttendance({ ...base, status, checkIn: "", checkOut: "" }),
      ).toBeNull();
    }
  });

  it("allows empty check-in today because the server uses the current time", () => {
    expect(
      validateManualAttendance({ ...base, date: "2026-12-11", checkIn: "" }),
    ).toBeNull();
  });
});
