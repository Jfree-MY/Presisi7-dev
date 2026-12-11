import type { AppRole } from "../master-data/queries";
import type { AttendanceStatus } from "./queries";

export const ALL_ATTENDANCE_STATUSES: AttendanceStatus[] = [
  "hadir",
  "terlambat",
  "izin",
  "sakit",
  "alpa",
  "bolos",
];

export const PIKET_ATTENDANCE_STATUSES: AttendanceStatus[] = ["hadir", "terlambat", "bolos"];

export function canManageAttendance(role: AppRole | null): boolean {
  return role === "admin" || role === "petugas_tu" || role === "petugas_piket";
}

export function availableAttendanceStatuses(role: AppRole): AttendanceStatus[] {
  return role === "petugas_piket" ? PIKET_ATTENDANCE_STATUSES : ALL_ATTENDANCE_STATUSES;
}

export function initialAttendanceStatus(
  role: AppRole,
  current: AttendanceStatus | null,
): AttendanceStatus {
  if (
    role === "petugas_piket" &&
    current !== null &&
    (current === "hadir" || current === "terlambat")
  ) {
    return "bolos";
  }
  return current ?? "hadir";
}

export function isPiketBlocked(
  role: AppRole,
  date: string,
  today: string,
  current: AttendanceStatus | null,
): boolean {
  if (role !== "petugas_piket") return false;
  if (date !== today) return true;
  return current !== null && current !== "hadir" && current !== "terlambat";
}

export function toJakartaTimestamp(date: string, time: string): string | undefined {
  if (!date || !time) return undefined;
  return new Date(`${date}T${time}:00+07:00`).toISOString();
}

type ValidationInput = {
  date: string;
  today: string;
  status: AttendanceStatus;
  checkIn: string;
  checkOut: string;
  reason: string;
};

export function validateManualAttendance(input: ValidationInput): string | null {
  if (input.reason.trim().length < 5) {
    return "Alasan minimal 5 karakter.";
  }

  const present = input.status === "hadir" || input.status === "terlambat";
  if (!present) return null;

  if (input.date !== input.today && !input.checkIn) {
    return "Waktu masuk wajib diisi untuk tanggal lampau.";
  }
  if (input.checkOut && input.checkIn && input.checkOut < input.checkIn) {
    return "Waktu pulang tidak boleh lebih awal dari waktu masuk.";
  }
  return null;
}
