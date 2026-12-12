export type SchedulerTone = "ok" | "warn" | "error";

export type SchedulerHealth = {
  job: {
    jobname: string;
    schedule: string;
    active: boolean;
  } | null;
  last_run: {
    status: string;
    processed: number;
    skipped: number;
    failed: number;
    started_at: string;
    finished_at: string | null;
    detail: Record<string, unknown> | null;
  } | null;
  server_now: string;
};

const timeFormatter = new Intl.DateTimeFormat("id-ID", {
  hour: "2-digit",
  minute: "2-digit",
  timeZone: "Asia/Jakarta",
});

const STALE_AFTER_MINUTES = 45;

export function describeSchedulerHealth(health: SchedulerHealth | null): {
  tone: SchedulerTone;
  label: string;
  detail: string;
} {
  if (!health) {
    return {
      tone: "warn",
      label: "Status belum tersedia",
      detail: "Status scheduler belum dapat dimuat.",
    };
  }

  if (!health.job) {
    return {
      tone: "error",
      label: "Job cron tidak ditemukan",
      detail: "Job presisi7-daily-alpa tidak ada di pg_cron.",
    };
  }

  if (!health.job.active) {
    return {
      tone: "error",
      label: "Scheduler nonaktif",
      detail: `Job ${health.job.jobname} ada tetapi tidak aktif.`,
    };
  }

  const run = health.last_run;
  if (!run) {
    return {
      tone: "warn",
      label: "Belum ada run",
      detail: `Jadwal ${health.job.schedule}, tetapi belum ada catatan job_runs.`,
    };
  }

  const started = new Date(run.started_at);
  const now = new Date(health.server_now);
  const minutesAgo = Math.max(
    0,
    Math.round((now.getTime() - started.getTime()) / 60_000),
  );
  const time = Number.isNaN(started.getTime())
    ? "waktu tidak dikenal"
    : `${timeFormatter.format(started)} WIB`;
  const counts = `${run.processed} diproses, ${run.skipped} dilewati, ${run.failed} gagal`;

  if (run.status === "failed") {
    return {
      tone: "error",
      label: "Run terakhir gagal",
      detail: `Terakhir ${time} · ${counts}.`,
    };
  }

  if (minutesAgo > STALE_AFTER_MINUTES) {
    return {
      tone: "warn",
      label: "Run terakhir terlambat",
      detail: `Terakhir ${time} (± ${minutesAgo} menit lalu).`,
    };
  }

  if (run.status === "partial") {
    return {
      tone: "warn",
      label: "Run terakhir sebagian gagal",
      detail: `Terakhir ${time} · ${counts}.`,
    };
  }

  if (run.status === "skipped") {
    return {
      tone: "ok",
      label: "Scheduler aktif",
      detail: `Terakhir ${time} · tidak ada alpa baru (${counts}).`,
    };
  }

  return {
    tone: "ok",
    label: "Scheduler aktif",
    detail: `Terakhir ${time} · ${counts}.`,
  };
}
