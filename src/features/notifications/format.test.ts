import { describe, expect, it } from "vitest";
import { notificationTimeLabel, notificationTypeLabel } from "./format";

const now = new Date("2026-12-11T10:00:00+07:00");

describe("notificationTimeLabel", () => {
  it("labels the first minute as new", () => {
    expect(notificationTimeLabel("2026-12-11T09:59:30+07:00", now)).toBe("Baru saja");
  });

  it("labels minutes and hours ago", () => {
    expect(notificationTimeLabel("2026-12-11T09:35:00+07:00", now)).toBe("25 menit lalu");
    expect(notificationTimeLabel("2026-12-11T04:00:00+07:00", now)).toBe("6 jam lalu");
  });

  it("falls back to a full date for older notifications", () => {
    expect(notificationTimeLabel("2026-12-09T08:05:00+07:00", now)).toBe("9 Des 2026 08:05");
  });

  it("returns an empty label for invalid input", () => {
    expect(notificationTimeLabel("bukan-tanggal", now)).toBe("");
  });
});

describe("notificationTypeLabel", () => {
  it("maps known prefixes to Indonesian labels", () => {
    expect(notificationTypeLabel("request.approved")).toBe("Pengajuan");
    expect(notificationTypeLabel("account.welcome")).toBe("Akun");
    expect(notificationTypeLabel("attendance.auto_alpa")).toBe("Presensi");
    expect(notificationTypeLabel("device.paired")).toBe("Perangkat");
  });

  it("falls back to a generic label", () => {
    expect(notificationTypeLabel("unknown.type")).toBe("Informasi");
  });
});
