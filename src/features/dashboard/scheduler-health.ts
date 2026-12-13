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
  cleanup?: {
    job: {
      jobname: string;
      schedule: string;
      active: boolean;
    } | null;
    last_run: {
      status: string;
      return_message: string | null;
      started_at: string;
      finished_at: string | null;
    } | null;
  };
  server_now: string;
};

const timeFormatter = new Intl.DateTimeFormat("id-ID", {
  hour: "2-digit",
  minute: "2-digit",
  timeZone: "Asia/Jakarta",
});

const dateTimeFormatter = new Intl.DateTimeFormat("id-ID", {
  day: "numeric",
  month: "short",
  hour: "2-digit",
  minute: "2-digit",
  timeZone: "Asia/Jakarta",
});

const STALE_AFTER_MINUTES = 45;
const CLEANUP_STALE_AFTER_MINUTES = 8 * 24 * 60;

function minutesSince(serverNow: string, startedAt: string): number {
  const started = new Date(startedAt);
  const now = new Date(serverNow);
  return Math.max(0, Math.round((now.getTime() - started.getTime()) / 60_000));
}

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
  const minutesAgo = minutesSince(health.server_now, run.started_at);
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

export function describeCleanupHealth(health: SchedulerHealth | null): {
  tone: SchedulerTone;
  label: string;
  detail: string;
} {
  const cleanup = health?.cleanup;
  if (!cleanup?.job) {
    return {
      tone: "error",
      label: "Job pembersihan tidak ditemukan",
      detail: "Job presisi7-maintenance-cleanup tidak ada di pg_cron.",
    };
  }

  if (!cleanup.job.active) {
    return {
      tone: "error",
      label: "Pembersihan nonaktif",
      detail: `Job ${cleanup.job.jobname} ada tetapi tidak aktif.`,
    };
  }

  const run = cleanup.last_run;
  if (!run) {
    return {
      tone: "warn",
      label: "Pembersihan belum berjalan",
      detail: `Jadwal ${cleanup.job.schedule}; run pertama belum tercatat.`,
    };
  }

  const started = new Date(run.started_at);
  const time = Number.isNaN(started.getTime())
    ? "waktu tidak dikenal"
    : `${dateTimeFormatter.format(started)} WIB`;

  if (run.status !== "succeeded") {
    return {
      tone: "error",
      label: "Pembersihan terakhir gagal",
      detail: `Terakhir ${time} · ${run.return_message ?? "tanpa pesan"}.`,
    };
  }

  if (health && minutesSince(health.server_now, run.started_at) > CLEANUP_STALE_AFTER_MINUTES) {
    return {
      tone: "warn",
      label: "Pembersihan terlambat",
      detail: `Terakhir ${time}; jadwal mingguan belum berjalan.`,
    };
  }

  return {
    tone: "ok",
    label: "Pembersihan aktif",
    detail: `Terakhir ${time}.`,
  };
}
