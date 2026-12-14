import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";

export const BACKUP_SCHEMA = "presisi7-backup";
export const BACKUP_VERSION = 1;
export const MAX_BACKUP_FILE_BYTES = 30 * 1024 * 1024;
export const RESTORE_PHRASE = "PULIHKAN DATA";
export const RESET_PHRASE = "HAPUS SEMUA DATA";

export const BACKUP_TABLE_NAMES = [
  "academic_years",
  "classes",
  "students",
  "student_enrollments",
  "schedules",
  "school_calendar",
  "attendance_requests",
  "attendance",
  "attendance_events",
  "qr_tokens",
] as const;

export type BackupTableName = (typeof BACKUP_TABLE_NAMES)[number];

export type BackupCounts = Record<string, number>;

export type BackupPayload = {
  schema: string;
  version: number;
  created_at: string;
  school_name: string;
  settings: Record<string, unknown> | null;
  tables: Partial<Record<BackupTableName, unknown[]>>;
  accounts?: unknown[] | undefined;
  counts?: BackupCounts | undefined;
  excluded_tables?: string[] | undefined;
};

export type BackupFileInfo = {
  fileName: string;
  fileSize: number;
  createdAt: string;
  schoolName: string;
  counts: BackupCounts;
  payload: BackupPayload;
};

const COUNT_LABELS: Record<string, string> = {
  academic_years: "Tahun ajaran",
  classes: "Kelas",
  students: "Siswa",
  student_enrollments: "Pendaftaran siswa",
  schedules: "Jadwal",
  school_calendar: "Entri kalender",
  attendance_requests: "Pengajuan izin/sakit",
  attendance: "Catatan kehadiran",
  attendance_events: "Riwayat scan",
  qr_tokens: "Token QR",
  devices: "Perangkat",
  accounts: "Akun pengguna",
  student_accounts: "Akun siswa",
  staff_accounts: "Akun staf",
  admin_accounts: "Akun admin",
};

export function countLabel(key: string): string {
  return COUNT_LABELS[key] ?? key;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function normalizeCounts(value: unknown, tables: BackupPayload["tables"]): BackupCounts {
  const counts: BackupCounts = {};
  if (isRecord(value)) {
    for (const [key, raw] of Object.entries(value)) {
      const numeric = Number(raw);
      if (Number.isFinite(numeric) && numeric >= 0) counts[key] = numeric;
    }
  }
  for (const name of BACKUP_TABLE_NAMES) {
    if (counts[name] === undefined) counts[name] = tables[name]?.length ?? 0;
  }
  return counts;
}

/**
 * Validates a backup file before anything is sent to the server. The server
 * validates again, but a clear message here keeps invalid files from becoming
 * a failed restore that touches the database.
 */
export function parseBackupPayload(raw: unknown): BackupPayload {
  if (!isRecord(raw)) {
    throw new Error("Isi backup tidak dikenali.");
  }
  if (raw.schema !== BACKUP_SCHEMA) {
    throw new Error("Berkas ini bukan backup Presisi7.");
  }
  const version = Number(raw.version);
  if (version !== BACKUP_VERSION) {
    throw new Error(`Versi backup tidak didukung aplikasi ini (versi ${raw.version ?? "tidak diketahui"}).`);
  }
  if (!isRecord(raw.tables)) {
    throw new Error("Backup tidak memuat data tabel.");
  }
  for (const name of BACKUP_TABLE_NAMES) {
    const rows = raw.tables[name];
    if (rows !== undefined && !Array.isArray(rows)) {
      throw new Error(`Isi tabel ${name} pada backup tidak valid.`);
    }
  }
  const settings = isRecord(raw.settings) ? raw.settings : null;
  const tables = raw.tables as BackupPayload["tables"];
  if (raw.accounts !== undefined && !Array.isArray(raw.accounts)) {
    throw new Error("Data akun pada backup tidak valid.");
  }
  return {
    schema: BACKUP_SCHEMA,
    version: BACKUP_VERSION,
    created_at: typeof raw.created_at === "string" ? raw.created_at : "",
    school_name: typeof raw.school_name === "string" ? raw.school_name : "",
    settings,
    tables,
    accounts: Array.isArray(raw.accounts) ? raw.accounts : undefined,
    counts: normalizeCounts(raw.counts, tables),
    excluded_tables: Array.isArray(raw.excluded_tables)
      ? raw.excluded_tables.filter((item): item is string => typeof item === "string")
      : undefined,
  };
}

export function createBackupZip(payload: BackupPayload): Uint8Array {
  const manifest = {
    schema: BACKUP_SCHEMA,
    version: BACKUP_VERSION,
    created_at: payload.created_at,
    school_name: payload.school_name,
    counts: payload.counts ?? {},
    tables: Object.keys(payload.tables),
    excluded_tables: payload.excluded_tables ?? [],
  };
  return zipSync(
    {
      "manifest.json": strToU8(JSON.stringify(manifest, null, 2)),
      "data.json": strToU8(JSON.stringify(payload)),
    },
    { level: 6 },
  );
}

export function readBackupFile(buffer: Uint8Array): BackupPayload {
  let files: Record<string, Uint8Array>;
  try {
    files = unzipSync(buffer);
  } catch {
    throw new Error("Berkas tidak dapat dibaca sebagai ZIP. Pilih berkas backup .zip yang dibuat aplikasi ini.");
  }
  const entry = files["data.json"];
  if (!entry) {
    throw new Error("Berkas data.json tidak ditemukan di dalam ZIP.");
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(strFromU8(entry));
  } catch {
    throw new Error("Isi data.json rusak dan tidak dapat dibaca.");
  }
  return parseBackupPayload(parsed);
}

export function toFileInfo(fileName: string, fileSize: number, payload: BackupPayload): BackupFileInfo {
  return {
    fileName,
    fileSize,
    createdAt: payload.created_at,
    schoolName: payload.school_name,
    counts: payload.counts ?? normalizeCounts(undefined, payload.tables),
    payload,
  };
}

const dateTimeFormatter = new Intl.DateTimeFormat("id-ID", {
  day: "numeric",
  month: "long",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  timeZone: "Asia/Jakarta",
});

export function formatBackupDateTime(value: string): string {
  if (!value) return "Waktu tidak tercatat";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return dateTimeFormatter.format(date);
}

export function formatByteSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function backupFileName(createdAt: string): string {
  const date = new Date(createdAt);
  const source = Number.isNaN(date.getTime()) ? new Date() : date;
  const pad = (value: number) => String(value).padStart(2, "0");
  const stamp =
    `${source.getFullYear()}${pad(source.getMonth() + 1)}${pad(source.getDate())}` +
    `-${pad(source.getHours())}${pad(source.getMinutes())}`;
  return `presisi7-backup-${stamp}.zip`;
}
