import { describe, expect, it } from "vitest";
import { monthBounds, summarizeAttendance, type PortalAttendanceRecord } from "./summary";

function record(status: PortalAttendanceRecord["status"], day = 1): PortalAttendanceRecord {
  return {
    date: `2026-12-${String(day).padStart(2, "0")}`,
    status,
    checkInAt: null,
    checkOutAt: null,
  };
}

describe("summarizeAttendance", () => {
  it("counts every status and computes the weighted rate", () => {
    const summary = summarizeAttendance(
      [
        record("hadir", 1),
        record("hadir", 2),
        record("terlambat", 3),
        record("izin", 4),
        record("sakit", 5),
        record("alpa", 6),
        record("bolos", 7),
      ],
      "hadir_plus_terlambat",
    );

    expect(summary.recorded).toBe(7);
    expect(summary.hadir).toBe(2);
    expect(summary.terlambat).toBe(1);
    expect(summary.izin).toBe(1);
    expect(summary.sakit).toBe(1);
    expect(summary.alpa).toBe(1);
    expect(summary.bolos).toBe(1);
    expect(summary.effective).toBe(3);
    expect(summary.rate).toBeCloseTo(42.9);
  });

  it("counts only hadir when the school uses hadir_only", () => {
    const summary = summarizeAttendance(
      [record("hadir", 1), record("terlambat", 2)],
      "hadir_only",
    );

    expect(summary.effective).toBe(1);
    expect(summary.rate).toBe(50);
  });

  it("returns no rate when there are no records", () => {
    const summary = summarizeAttendance([], "hadir_plus_terlambat");

    expect(summary.recorded).toBe(0);
    expect(summary.rate).toBeNull();
  });
});

describe("monthBounds", () => {
  it("returns inclusive first and last day of the month", () => {
    expect(monthBounds("2026-12")).toEqual({ start: "2026-12-01", end: "2026-12-31" });
    expect(monthBounds("2028-02")).toEqual({ start: "2028-02-01", end: "2028-02-29" });
  });
});
