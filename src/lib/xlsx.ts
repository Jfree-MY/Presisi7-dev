export type SheetRow = Record<string, string>;

type XlsxModule = typeof import("xlsx");

async function loadXlsx(): Promise<XlsxModule> {
  return import("xlsx");
}

const headerAliases: Record<string, string> = {
  nama: "full_name",
  nama_lengkap: "full_name",
  name: "full_name",
  nis: "nis",
  nisn: "nisn",
  gender: "gender",
  jenis_kelamin: "gender",
  jk: "gender",
  kelas: "class_name",
  class: "class_name",
  class_name: "class_name",
  email: "email",
  password: "password",
  kata_sandi: "password",
  sandi: "password",
  role: "role",
  peran: "role",
  tipe_akun: "role",
};

function normalizeHeader(value: string): string {
  const key = value.trim().toLowerCase().replace(/\s+/g, "_");
  return headerAliases[key] ?? key;
}

export async function readSpreadsheet(file: File): Promise<SheetRow[]> {
  const XLSX = await loadXlsx();
  const buffer = await file.arrayBuffer();
  const workbook = XLSX.read(buffer, { type: "array" });
  const firstSheetName = workbook.SheetNames[0];
  if (!firstSheetName) {
    throw new Error("File tidak memiliki sheet.");
  }

  const sheet = workbook.Sheets[firstSheetName];
  if (!sheet) {
    throw new Error("Sheet pertama tidak dapat dibaca.");
  }

  const rawRows = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, {
    defval: "",
    raw: false,
  });

  const rows: SheetRow[] = [];
  for (const raw of rawRows) {
    const normalized: SheetRow = {};
    for (const [key, value] of Object.entries(raw)) {
      normalized[normalizeHeader(key)] = String(value ?? "").trim();
    }
    if (Object.values(normalized).some((value) => value.length > 0)) {
      rows.push(normalized);
    }
  }

  return rows;
}

export async function downloadWaliTemplate(): Promise<void> {
  const XLSX = await loadXlsx();
  const sheet = XLSX.utils.aoa_to_sheet([["full_name", "email"]]);
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, sheet, "Wali Kelas");
  XLSX.writeFile(workbook, "template-wali-kelas.xlsx");
}

export async function downloadStudentTemplate(): Promise<void> {
  const XLSX = await loadXlsx();
  const sheet = XLSX.utils.aoa_to_sheet([
    ["nis", "full_name", "nisn", "gender", "class_name"],
  ]);
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, sheet, "Siswa");
  XLSX.writeFile(workbook, "template-siswa.xlsx");
}

export async function downloadMasterAccountTemplate(): Promise<void> {
  const XLSX = await loadXlsx();
  const sheet = XLSX.utils.aoa_to_sheet([
    ["full_name", "email", "role"],
    ["Contoh Admin", "admin@sekolah.sch.id", "admin"],
    ["Contoh Staff TU", "tu@sekolah.sch.id", "petugas_tu"],
    ["Contoh Guru", "guru@sekolah.sch.id", "wali_kelas"],
  ]);
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, sheet, "Akun Master");
  XLSX.writeFile(workbook, "template-akun-master.xlsx");
}

export async function downloadStudentAccountTemplate(): Promise<void> {
  const XLSX = await loadXlsx();
  const sheet = XLSX.utils.aoa_to_sheet([
    ["nis", "full_name", "gender", "password"],
    ["2627002", "Nama Siswa", "L", "sandi-awal"],
  ]);
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, sheet, "Akun Siswa");
  XLSX.writeFile(workbook, "template-akun-siswa.xlsx");
}

export async function downloadClassGroupTemplate(): Promise<void> {
  const XLSX = await loadXlsx();
  const sheet = XLSX.utils.aoa_to_sheet([["nis"], ["2627002"], ["2627003"]]);
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, sheet, "Grup Kelas");
  XLSX.writeFile(workbook, "template-grup-kelas.xlsx");
}

function csvValue(value: string): string {
  return `"${value.replaceAll('"', '""')}"`;
}

export function downloadCredentialCsv(
  filename: string,
  rows: Array<{ full_name: string; email: string; password: string }>,
): void {
  const lines = [
    ["full_name", "email", "password"].map(csvValue).join(","),
    ...rows.map((row) =>
      [row.full_name, row.email, row.password].map(csvValue).join(","),
    ),
  ];
  const blob = new Blob([lines.join("\r\n")], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  URL.revokeObjectURL(url);
}
