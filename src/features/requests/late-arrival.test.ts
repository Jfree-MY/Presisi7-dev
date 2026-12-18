import { describe, expect, it } from "vitest";
import {
  clockDot,
  lateArrivalCutoffMessage,
  lateArrivalNote,
  PENDING_LATE_ARRIVAL_NOTE,
} from "./late-arrival";

describe("izin datang terlambat", () => {
  it("formats cutoff and arrival clock labels with a dot", () => {
    expect(clockDot("09:00")).toBe("09.00");
    expect(clockDot("09:00:00")).toBe("09.00");
    expect(lateArrivalCutoffMessage("09:00")).toBe(
      "batas waktu pengajuan izin datang terlambat maksimal pukul 09.00",
    );
    expect(lateArrivalNote("10:15:00")).toBe(
      "izin datang terlambat sampai pukul 10.15",
    );
    expect(lateArrivalNote(null)).toBe("izin datang terlambat");
  });

  it("keeps the pending approval note", () => {
    expect(PENDING_LATE_ARRIVAL_NOTE).toBe(
      "Pengajuan izin datang terlambat belum disetujui oleh TU",
    );
  });
});
