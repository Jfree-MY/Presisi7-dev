export const JAKARTA_TIME_ZONE = "Asia/Jakarta";

const jakartaParts = new Intl.DateTimeFormat("en-GB", {
  timeZone: JAKARTA_TIME_ZONE,
  year: "numeric",
  month: "numeric",
  day: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
});

const monthNames = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "Mei",
  "Jun",
  "Jul",
  "Agu",
  "Sep",
  "Okt",
  "Nov",
  "Des",
];

function partsOf(date: Date): Record<string, string> {
  const result: Record<string, string> = {};
  for (const part of jakartaParts.formatToParts(date)) {
    if (part.type !== "literal") result[part.type] = part.value;
  }
  return result;
}

export function notificationTimeLabel(iso: string, now: Date = new Date()): string {
  const created = new Date(iso);
  if (Number.isNaN(created.getTime())) return "";

  const diffMs = now.getTime() - created.getTime();
  const minute = 60_000;
  const hour = 60 * minute;

  if (diffMs >= 0 && diffMs < minute) return "Baru saja";
  if (diffMs >= 0 && diffMs < hour) {
    const minutes = Math.floor(diffMs / minute);
    return `${minutes} menit lalu`;
  }
  if (diffMs >= 0 && diffMs < 24 * hour) {
    const hours = Math.floor(diffMs / hour);
    return `${hours} jam lalu`;
  }

  const parts = partsOf(created);
  const day = Number(parts.day);
  const month = monthNames[Number(parts.month) - 1] ?? "";
  const hourPart = parts.hour === "24" ? "00" : parts.hour;
  return `${day} ${month} ${parts.year} ${hourPart}:${parts.minute}`;
}

export function notificationTypeLabel(type: string): string {
  if (type.startsWith("request.")) return "Pengajuan";
  if (type.startsWith("account.")) return "Akun";
  if (type.startsWith("attendance.")) return "Presensi";
  if (type.startsWith("device.")) return "Perangkat";
  return "Informasi";
}
