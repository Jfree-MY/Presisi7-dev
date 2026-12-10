export type TrendRow = {
  attendance_date: string;
  status: string;
  total: number;
};

export type TrendPoint = {
  date: string;
  label: string;
  rate: number | null;
  present: number;
  recorded: number;
  hadir: number;
  terlambat: number;
  alpa: number;
  bolos: number;
};

export type TrendSummary = {
  averageRate: number | null;
  recordedDays: number;
  alpa: number;
};

const dayLabel = new Intl.DateTimeFormat("id-ID", {
  day: "numeric",
  month: "short",
  timeZone: "UTC",
});

const percentFormat = new Intl.NumberFormat("id-ID", {
  maximumFractionDigits: 1,
});

export function addDays(date: string, days: number): string {
  const [year, month, day] = date.split("-").map(Number);
  const value = new Date(Date.UTC(year ?? 2000, (month ?? 1) - 1, (day ?? 1) + days));
  return value.toISOString().slice(0, 10);
}

export function formatPercent(value: number | null): string {
  return value === null ? "-" : `${percentFormat.format(value)}%`;
}

function countByDate(rows: TrendRow[]): Map<string, Map<string, number>> {
  const counts = new Map<string, Map<string, number>>();
  for (const row of rows) {
    let byStatus = counts.get(row.attendance_date);
    if (!byStatus) {
      byStatus = new Map<string, number>();
      counts.set(row.attendance_date, byStatus);
    }
    byStatus.set(row.status, (byStatus.get(row.status) ?? 0) + row.total);
  }
  return counts;
}

export function buildTrendPoints(
  rows: TrendRow[],
  startDate: string,
  endDate: string,
  formula: string,
): TrendPoint[] {
  const counts = countByDate(rows);
  const includeTerlambat = formula === "hadir_plus_terlambat";
  const points: TrendPoint[] = [];

  for (let date = startDate; date <= endDate; date = addDays(date, 1)) {
    const byStatus = counts.get(date);
    const hadir = byStatus?.get("hadir") ?? 0;
    const terlambat = byStatus?.get("terlambat") ?? 0;
    const alpa = byStatus?.get("alpa") ?? 0;
    const bolos = byStatus?.get("bolos") ?? 0;
    const recorded = byStatus
      ? [...byStatus.values()].reduce((total, value) => total + value, 0)
      : 0;
    const present = hadir + (includeTerlambat ? terlambat : 0);

    points.push({
      date,
      label: dayLabel.format(new Date(`${date}T00:00:00Z`)),
      rate: recorded > 0 ? (present / recorded) * 100 : null,
      present,
      recorded,
      hadir,
      terlambat,
      alpa,
      bolos,
    });
  }

  return points;
}

export function summarizeTrend(points: TrendPoint[]): TrendSummary {
  let recorded = 0;
  let present = 0;
  let alpa = 0;
  let recordedDays = 0;

  for (const point of points) {
    if (point.recorded === 0) continue;
    recordedDays += 1;
    recorded += point.recorded;
    present += point.present;
    alpa += point.alpa;
  }

  return {
    averageRate: recorded > 0 ? (present / recorded) * 100 : null,
    recordedDays,
    alpa,
  };
}
