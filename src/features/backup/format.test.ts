import { describe, expect, it } from "vitest";
import {
  BACKUP_SCHEMA,
  backupFileName,
  countLabel,
  createBackupZip,
  formatByteSize,
  parseBackupPayload,
  readBackupFile,
  toFileInfo,
  type BackupPayload,
} from "./format";

function payload(): BackupPayload {
  return {
    schema: BACKUP_SCHEMA,
    version: 1,
    created_at: "2026-12-14T02:15:00Z",
    school_name: "Sekolah Uji",
    settings: { school_name: "Sekolah Uji", theme_color: "#0F766E" },
    tables: {
      students: [{ id: "s1", full_name: "Siswa Satu" }],
      classes: [{ id: "c1", name: "X 1" }],
      attendance: [{ id: "a1" }, { id: "a2" }],
    },
    counts: { students: 1, classes: 1, attendance: 2, accounts: 3 },
    accounts: [
      { id: "u1", email: "admin@example.test" },
      { id: "u2", email: "siswa@example.test" },
      { id: "u3", email: "tu@example.test" },
    ],
    excluded_tables: ["devices"],
  };
}

describe("backup format", () => {
  it("writes a zip that can be read back", () => {
    const zip = createBackupZip(payload());
    const parsed = readBackupFile(zip);
    expect(parsed.school_name).toBe("Sekolah Uji");
    expect(parsed.tables.students).toHaveLength(1);
    expect(parsed.counts?.attendance).toBe(2);
  });

  it("rejects a payload with a different schema", () => {
    expect(() => parseBackupPayload({ ...payload(), schema: "lain" })).toThrow(/bukan backup Presisi7/i);
  });

  it("rejects an unsupported version", () => {
    expect(() => parseBackupPayload({ ...payload(), version: 7 })).toThrow(/versi backup/i);
  });

  it("rejects a table that is not an array", () => {
    const broken = payload();
    broken.tables.classes = { id: "c1" } as unknown as unknown[];
    expect(() => parseBackupPayload(broken)).toThrow(/tabel classes/i);
  });

  it("keeps account rows and rejects invalid account data", () => {
    const parsed = parseBackupPayload(payload());
    expect(parsed.accounts).toHaveLength(3);
    expect(() => parseBackupPayload({ ...payload(), accounts: { id: "u1" } })).toThrow(/akun/i);
  });

  it("still accepts a backup without accounts", () => {
    const older = payload();
    delete older.accounts;
    const parsed = parseBackupPayload(older);
    expect(parsed.accounts).toBeUndefined();
  });

  it("fills counts from table lengths when counts are absent", () => {
    const parsed = parseBackupPayload({ ...payload(), counts: undefined });
    expect(parsed.counts?.students).toBe(1);
    expect(parsed.counts?.classes).toBe(1);
    expect(parsed.counts?.attendance).toBe(2);
    expect(parsed.counts?.schedules).toBe(0);
  });

  it("reports file metadata for the preview", () => {
    const info = toFileInfo("backup.zip", 2048, payload());
    expect(info.fileName).toBe("backup.zip");
    expect(info.schoolName).toBe("Sekolah Uji");
    expect(info.counts.students).toBe(1);
  });

  it("formats labels, sizes, and file names", () => {
    expect(countLabel("attendance")).toBe("Catatan kehadiran");
    expect(countLabel("accounts")).toBe("Akun pengguna");
    expect(countLabel("student_accounts")).toBe("Akun siswa");
    expect(countLabel("unknown_key")).toBe("unknown_key");
    expect(formatByteSize(700)).toBe("700 B");
    expect(formatByteSize(2048)).toBe("2.0 KB");
    expect(backupFileName("2026-12-14T02:15:00Z")).toMatch(/^presisi7-backup-\d{8}-\d{4}\.zip$/);
  });

  it("fails clearly for a zip without data.json", () => {
    expect(() => readBackupFile(new Uint8Array([1, 2, 3]))).toThrow(/ZIP/i);
  });
});
