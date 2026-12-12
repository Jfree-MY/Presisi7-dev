import { describe, expect, it } from "vitest";
import { describeSchedulerHealth, type SchedulerHealth } from "./scheduler-health";

const now = "2026-12-13T08:45:00.000Z";

function health(overrides: Partial<SchedulerHealth> = {}): SchedulerHealth {
  return {
    job: { jobname: "presisi7-daily-alpa", schedule: "*/15 * * * *", active: true },
    last_run: {
      status: "success",
      processed: 0,
      skipped: 9,
      failed: 0,
      started_at: "2026-12-13T08:30:00.000Z",
      finished_at: "2026-12-13T08:30:01.000Z",
      detail: null,
    },
    server_now: now,
    ...overrides,
  };
}

describe("describeSchedulerHealth", () => {
  it("returns a warning when health is unavailable", () => {
    expect(describeSchedulerHealth(null).tone).toBe("warn");
  });

  it("reports a missing cron job", () => {
    expect(describeSchedulerHealth(health({ job: null })).tone).toBe("error");
  });

  it("reports an inactive cron job", () => {
    const result = describeSchedulerHealth(
      health({ job: { jobname: "presisi7-daily-alpa", schedule: "*/15 * * * *", active: false } }),
    );
    expect(result.tone).toBe("error");
    expect(result.label).toMatch(/nonaktif/i);
  });

  it("warns when there has never been a run", () => {
    expect(describeSchedulerHealth(health({ last_run: null })).tone).toBe("warn");
  });

  it("reports a failed last run", () => {
    const result = describeSchedulerHealth(
      health({ last_run: { ...health().last_run!, status: "failed" } }),
    );
    expect(result.tone).toBe("error");
    expect(result.label).toMatch(/gagal/i);
  });

  it("warns when the last run is stale", () => {
    const result = describeSchedulerHealth(
      health({
        last_run: {
          ...health().last_run!,
          started_at: "2026-12-13T06:00:00.000Z",
        },
      }),
    );
    expect(result.tone).toBe("warn");
    expect(result.label).toMatch(/terlambat/i);
  });

  it("warns on a partial run", () => {
    expect(
      describeSchedulerHealth(
        health({ last_run: { ...health().last_run!, status: "partial" } }),
      ).tone,
    ).toBe("warn");
  });

  it("accepts a fresh successful run", () => {
    expect(describeSchedulerHealth(health()).tone).toBe("ok");
  });

  it("accepts a fresh skipped run", () => {
    expect(
      describeSchedulerHealth(
        health({ last_run: { ...health().last_run!, status: "skipped" } }),
      ).tone,
    ).toBe("ok");
  });
});
