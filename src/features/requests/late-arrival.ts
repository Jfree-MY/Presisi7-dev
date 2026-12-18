export const PENDING_LATE_ARRIVAL_NOTE =
  "Pengajuan izin datang terlambat belum disetujui oleh TU";

export function clockDot(value: string): string {
  return value.slice(0, 5).replace(":", ".");
}

export function lateArrivalCutoffMessage(cutoff: string): string {
  return `batas waktu pengajuan izin datang terlambat maksimal pukul ${clockDot(cutoff)}`;
}

export function lateArrivalNote(partialAt: string | null): string {
  return partialAt
    ? `izin datang terlambat sampai pukul ${clockDot(partialAt)}`
    : "izin datang terlambat";
}
