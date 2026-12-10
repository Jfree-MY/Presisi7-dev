export const portalStatuses = [
  "hadir",
  "terlambat",
  "izin",
  "sakit",
  "alpa",
  "bolos",
] as const;

export type PortalAttendanceStatus = (typeof portalStatuses)[number];

export type PortalAttendanceRecord = {
  date: string;
  status: PortalAttendanceStatus;
  checkInAt: string | null;
  checkOutAt: string | null;
};

export type PortalAttendanceSummary = {
  recorded: number;
  hadir: number;
  terlambat: number;
  izin: number;
  sakit: number;
  alpa: number;
  bolos: number;
  effective: number;
  rate: number | null;
};

export function summarizeAttendance(
  records: PortalAttendanceRecord[],
  formula: string,
): PortalAttendanceSummary {
  const counts: Record<PortalAttendanceStatus, number> = {
    hadir: 0,
    terlambat: 0,
    izin: 0,
    sakit: 0,
    alpa: 0,
    bolos: 0,
  };

  for (const record of records) {
    counts[record.status] += 1;
  }

  const effective = counts.hadir + (formula === "hadir_plus_terlambat" ? counts.terlambat : 0);
  const recorded = records.length;
  const rate = recorded > 0 ? Math.round((1000 * effective) / recorded) / 10 : null;

  return {
    recorded,
    hadir: counts.hadir,
    terlambat: counts.terlambat,
    izin: counts.izin,
    sakit: counts.sakit,
    alpa: counts.alpa,
    bolos: counts.bolos,
    effective,
    rate,
  };
}

export function monthBounds(month: string): { start: string; end: string } {
  const [yearText, monthText] = month.split("-");
  const year = Number(yearText);
  const monthIndex = Number(monthText);
  const lastDay = new Date(Date.UTC(year, monthIndex, 0)).getUTCDate();
  const padded = String(monthIndex).padStart(2, "0");
  return {
    start: `${yearText}-${padded}-01`,
    end: `${yearText}-${padded}-${String(lastDay).padStart(2, "0")}`,
  };
}

export function currentJakartaMonth(): string {
  return new Intl.DateTimeFormat("en-CA", {
    year: "numeric",
    month: "2-digit",
    timeZone: "Asia/Jakarta",
  }).format(new Date());
}

export function jakartaToday(): string {
  return new Intl.DateTimeFormat("en-CA", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    timeZone: "Asia/Jakarta",
  }).format(new Date());
}

export function jakartaDayOfWeek(): number {
  const label = new Intl.DateTimeFormat("en-US", {
    weekday: "short",
    timeZone: "Asia/Jakarta",
  }).format(new Date());
  const map: Record<string, number> = {
    Mon: 1,
    Tue: 2,
    Wed: 3,
    Thu: 4,
    Fri: 5,
    Sat: 6,
    Sun: 7,
  };
  return map[label] ?? 1;
}
