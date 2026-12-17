import { afterEach, describe, expect, it, vi } from "vitest";
import * as XLSX from "xlsx-js-style";
import { downloadXls } from "./export";

function readBlob(blob: Blob): Promise<ArrayBuffer> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as ArrayBuffer);
    reader.onerror = () => reject(reader.error);
    reader.readAsArrayBuffer(blob);
  });
}

describe("downloadXls signature block", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("writes the place, date, names, and NIP below the legend", async () => {
    let captured: Blob | null = null;
    Object.defineProperty(URL, "createObjectURL", {
      configurable: true,
      value: vi.fn((blob: Blob) => {
        captured = blob;
        return "blob:mock";
      }),
    });
    Object.defineProperty(URL, "revokeObjectURL", {
      configurable: true,
      value: vi.fn(),
    });
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});

    await downloadXls({
      fileName: "uji.xlsx",
      sheetName: "Harian",
      title: "LAPORAN PRESENSI HARIAN",
      schoolName: "Sekolah Uji",
      meta: ["Kelas: X AKL 1"],
      legend: ["Hadir", "Alpa"],
      header: ["No", "NIS", "Nama", "Kelas", "Status"],
      widths: [5, 14, 28, 14, 14],
      leftColumns: [2],
      rows: [[1, "001", "Siswa Uji", "X AKL 1", "Hadir"]],
      signature: {
        place: "Pandeglang",
        date: "16 Desember 2026",
        tuName: "Petugas TU Uji",
        tuNip: "19800101 200501 1 001",
        studentAffairsName: "Wakil Kesiswaan Uji",
        studentAffairsNip: "19820202 200602 2 002",
        principalName: "Kepala Sekolah Uji",
        principalNip: "19750303 200003 1 003",
      },
    });

    expect(captured).not.toBeNull();
    const bytes = new Uint8Array(await readBlob(captured as unknown as Blob));
    const workbook = XLSX.read(bytes, { type: "array" });
    const sheetName = workbook.SheetNames[0];
    expect(sheetName).toBeTruthy();
    const sheet = sheetName ? workbook.Sheets[sheetName] : undefined;
    expect(sheet).toBeTruthy();
    if (!sheet) return;

    const rows = XLSX.utils.sheet_to_json<string[]>(sheet, { header: 1, raw: false });
    const text = rows.flat().join(" | ");

    expect(text).toContain("Hadir");
    expect(text).toContain("Alpa");
    expect(text).toContain("Pandeglang, 16 Desember 2026");
    expect(text).toContain("Wakil Kepala Bidang Kesiswaan,");
    expect(text).toContain("Staf TU/Petugas Kesiswaan,");
    expect(text).toContain("Mengetahui,");
    expect(text).toContain("Kepala Sekolah");
    expect(text).toContain("Petugas TU Uji");
    expect(text).toContain("Wakil Kesiswaan Uji");
    expect(text).toContain("Kepala Sekolah Uji");
    expect(text).toContain("NIP 19750303 200003 1 003");

    const findRow = (needle: string) =>
      rows.find((row) => row.some((cell) => String(cell ?? "").includes(needle)));
    const findCol = (row: string[], needle: string) =>
      row.findIndex((cell) => String(cell ?? "").includes(needle));

    const placeRow = findRow("Pandeglang, 16 Desember 2026");
    const labelRow = findRow("Wakil Kepala Bidang Kesiswaan,");
    const nameRow = findRow("Wakil Kesiswaan Uji");
    const givenRow = findRow("Mengetahui,");
    const principalNameRow = findRow("Kepala Sekolah Uji");
    expect(placeRow).toBeTruthy();
    expect(labelRow).toBeTruthy();
    expect(nameRow).toBeTruthy();
    expect(givenRow).toBeTruthy();
    expect(principalNameRow).toBeTruthy();
    if (!placeRow || !labelRow || !nameRow || !givenRow || !principalNameRow) return;

    // Tiga kolom: kiri (Wakil Kepala), tengah (Kepala Sekolah), kanan (Staf TU + tempat/tanggal).
    const leftCol = findCol(labelRow, "Wakil Kepala Bidang Kesiswaan,");
    const rightCol = findCol(labelRow, "Staf TU/Petugas Kesiswaan,");
    const centerCol = findCol(givenRow, "Mengetahui,");
    expect(leftCol).toBe(0);
    expect(centerCol).toBeGreaterThan(leftCol);
    expect(rightCol).toBeGreaterThan(centerCol);
    expect(findCol(placeRow, "Pandeglang, 16 Desember 2026")).toBe(rightCol);
    expect(findCol(nameRow, "Petugas TU Uji")).toBe(rightCol);
    expect(findCol(nameRow, "Wakil Kesiswaan Uji")).toBe(leftCol);
    expect(findCol(principalNameRow, "Kepala Sekolah Uji")).toBe(centerCol);
  });
});
