import type { AttendanceStatus } from "./queries";

export const STATUS_ORDER: AttendanceStatus[] = [
  "hadir",
  "terlambat",
  "izin",
  "sakit",
  "alpa",
  "bolos",
];

export const statusLabels: Record<AttendanceStatus, string> = {
  hadir: "Hadir",
  terlambat: "Terlambat",
  izin: "Izin",
  sakit: "Sakit",
  alpa: "Alpa",
  bolos: "Bolos",
};

export const statusShort: Record<AttendanceStatus, string> = {
  hadir: "H",
  terlambat: "T",
  izin: "I",
  sakit: "S",
  alpa: "A",
  bolos: "B",
};

export function isAttendanceStatus(value: string | undefined): value is AttendanceStatus {
  return Boolean(value && value in statusLabels);
}

const dateFormatter = new Intl.DateTimeFormat("id-ID", {
  weekday: "long",
  day: "numeric",
  month: "long",
  year: "numeric",
  timeZone: "UTC",
});

const monthFormatter = new Intl.DateTimeFormat("id-ID", {
  month: "long",
  year: "numeric",
  timeZone: "UTC",
});

const reportDateFormatter = new Intl.DateTimeFormat("id-ID", {
  day: "numeric",
  month: "long",
  year: "numeric",
  timeZone: "UTC",
});

export function formatLongDate(value: string): string {
  return dateFormatter.format(new Date(`${value}T00:00:00Z`));
}

export function formatReportDate(value: string): string {
  return reportDateFormatter.format(new Date(`${value}T00:00:00Z`));
}

export function formatMonth(value: string): string {
  return monthFormatter.format(new Date(`${value}-01T00:00:00Z`));
}

export function formatRate(value: number | string | null): string {
  const numeric = typeof value === "string" ? Number(value) : value;
  if (numeric === null || numeric === undefined || Number.isNaN(numeric)) return "-";
  return `${numeric.toFixed(1).replace(".", ",")}%`;
}

export function jakartaToday(): string {
  return new Intl.DateTimeFormat("en-CA", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    timeZone: "Asia/Jakarta",
  }).format(new Date());
}

export function jakartaMonth(): string {
  return jakartaToday().slice(0, 7);
}

export function shiftDays(value: string, days: number): string {
  const date = new Date(`${value}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

export function weekdayShort(value: string): string {
  const date = new Date(`${value}T00:00:00Z`);
  return ["Min", "Sen", "Sel", "Rab", "Kam", "Jum", "Sab"][date.getUTCDay()] ?? "-";
}

export function dayDate(monthValue: string, day: number): string {
  return `${monthValue}-${String(day).padStart(2, "0")}`;
}

export function isWeekend(value: string): boolean {
  const dow = new Date(`${value}T00:00:00Z`).getUTCDay();
  return dow === 0 || dow === 6;
}
