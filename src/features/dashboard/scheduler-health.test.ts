import { describe, expect, it } from "vitest";
import {
  describeCleanupHealth,
  describeSchedulerHealth,
  type SchedulerHealth,
} from "./scheduler-health";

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
    cleanup: {
      job: {
        jobname: "presisi7-maintenance-cleanup",
        schedule: "0 3 * * 0",
        active: true,
      },
      last_run: {
        status: "succeeded",
        return_message: "1 row",
        started_at: "2026-12-13T03:00:00.000Z",
        finished_at: "2026-12-13T03:00:01.000Z",
      },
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

  it("accepts a run within the hourly freshness window", () => {
    const result = describeSchedulerHealth(
      health({
        last_run: {
          ...health().last_run!,
          started_at: "2026-12-13T07:30:00.000Z",
        },
      }),
    );
    expect(result.tone).toBe("ok");
  });

  it("warns once the last run is 95 minutes old", () => {
    const result = describeSchedulerHealth(
      health({
        last_run: {
          ...health().last_run!,
          started_at: "2026-12-13T07:10:00.000Z",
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

describe("describeCleanupHealth", () => {
  it("reports a missing cleanup job", () => {
    expect(
      describeCleanupHealth(
        health({ cleanup: { job: null, last_run: null } }),
      ).tone,
    ).toBe("error");
  });

  it("reports an inactive cleanup job", () => {
    const result = describeCleanupHealth(
      health({
        cleanup: {
          job: {
            jobname: "presisi7-maintenance-cleanup",
            schedule: "0 3 * * 0",
            active: false,
          },
          last_run: health().cleanup!.last_run,
        },
      }),
    );
    expect(result.tone).toBe("error");
    expect(result.label).toMatch(/nonaktif/i);
  });

  it("warns when cleanup has never run", () => {
    const result = describeCleanupHealth(
      health({ cleanup: { job: health().cleanup!.job, last_run: null } }),
    );
    expect(result.tone).toBe("warn");
    expect(result.label).toMatch(/belum berjalan/i);
  });

  it("reports a failed cleanup run", () => {
    const result = describeCleanupHealth(
      health({
        cleanup: {
          job: health().cleanup!.job,
          last_run: {
            ...health().cleanup!.last_run!,
            status: "failed",
            return_message: "permission denied",
          },
        },
      }),
    );
    expect(result.tone).toBe("error");
    expect(result.detail).toContain("permission denied");
  });

  it("warns when cleanup is more than eight days old", () => {
    const result = describeCleanupHealth(
      health({
        cleanup: {
          job: health().cleanup!.job,
          last_run: {
            ...health().cleanup!.last_run!,
            started_at: "2026-12-01T03:00:00.000Z",
          },
        },
      }),
    );
    expect(result.tone).toBe("warn");
    expect(result.label).toMatch(/terlambat/i);
  });

  it("accepts a fresh successful cleanup run", () => {
    expect(describeCleanupHealth(health()).tone).toBe("ok");
  });
});
