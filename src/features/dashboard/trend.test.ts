import { describe, expect, it } from "vitest";
import { addDays, buildTrendPoints, formatPercent, summarizeTrend } from "./trend";

const rows = [
  { attendance_date: "2026-12-08", status: "hadir", total: 9 },
  { attendance_date: "2026-12-08", status: "terlambat", total: 1 },
  { attendance_date: "2026-12-08", status: "alpa", total: 2 },
  { attendance_date: "2026-12-10", status: "hadir", total: 4 },
  { attendance_date: "2026-12-10", status: "sakit", total: 1 },
];

describe("addDays", () => {
  it("moves across month boundaries without timezone drift", () => {
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
    expect(addDays("2026-03-01", -1)).toBe("2026-02-28");
  });
});

describe("buildTrendPoints", () => {
  it("fills every date in the range and aggregates statuses", () => {
    const points = buildTrendPoints(rows, "2026-12-08", "2026-12-10", "hadir_plus_terlambat");

    expect(points).toHaveLength(3);
    expect(points[0]).toMatchObject({ date: "2026-12-08", recorded: 12, present: 10, alpa: 2 });
    expect(points[0]?.rate).toBeCloseTo((10 / 12) * 100);
    expect(points[1]).toMatchObject({ date: "2026-12-09", recorded: 0, present: 0, rate: null });
    expect(points[2]).toMatchObject({ date: "2026-12-10", recorded: 5, present: 4 });
  });

  it("uses hadir only when the school formula says so", () => {
    const points = buildTrendPoints(rows, "2026-12-08", "2026-12-08", "hadir_only");
    expect(points[0]).toMatchObject({ recorded: 12, present: 9 });
    expect(points[0]?.rate).toBeCloseTo((9 / 12) * 100);
  });

  it("ignores rows outside the requested range", () => {
    const points = buildTrendPoints(rows, "2026-12-10", "2026-12-10", "hadir_plus_terlambat");
    expect(points).toHaveLength(1);
    expect(points[0]?.recorded).toBe(5);
  });
});

describe("summarizeTrend", () => {
  it("weights the average by the number of records", () => {
    const points = buildTrendPoints(rows, "2026-12-08", "2026-12-10", "hadir_plus_terlambat");
    const summary = summarizeTrend(points);

    expect(summary.recordedDays).toBe(2);
    expect(summary.alpa).toBe(2);
    expect(summary.averageRate).toBeCloseTo((14 / 17) * 100);
  });

  it("reports no average when nothing was recorded", () => {
    expect(summarizeTrend([])).toEqual({ averageRate: null, recordedDays: 0, alpa: 0 });
  });
});

describe("formatPercent", () => {
  it("uses Indonesian decimal commas", () => {
    expect(formatPercent(92.35)).toBe("92,4%");
    expect(formatPercent(null)).toBe("-");
  });
});
