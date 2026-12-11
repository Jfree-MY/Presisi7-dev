import { beforeAll, describe, expect, it } from "vitest";
import * as XLSX from "xlsx-js-style";
import { readSpreadsheet } from "./xlsx";

beforeAll(() => {
  // jsdom's File does not implement arrayBuffer(), which the browser reader uses.
  if (typeof File !== "undefined" && typeof File.prototype.arrayBuffer !== "function") {
    Object.defineProperty(File.prototype, "arrayBuffer", {
      configurable: true,
      value: function arrayBuffer(this: File): Promise<ArrayBuffer> {
        return new Promise((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(reader.result as ArrayBuffer);
          reader.onerror = () => reject(reader.error);
          reader.readAsArrayBuffer(this);
        });
      },
    });
  }
});

function makeFile(rows: unknown[][]): File {
  const sheet = XLSX.utils.aoa_to_sheet(rows);
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, sheet, "Sheet1");
  const data = XLSX.write(workbook, { type: "array", bookType: "xlsx" }) as ArrayBuffer;
  return new File([data], "data.xlsx", {
    type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  });
}

describe("readSpreadsheet", () => {
  it("maps headers, normalizes aliases, and stringifies cells", async () => {
    const rows = await readSpreadsheet(
      makeFile([
        ["NIS", "Nama Lengkap", "Jenis Kelamin", "Sandi"],
        [2627002, "Budi Santoso", "L", "rahasia-92"],
      ]),
    );

    expect(rows).toEqual([
      {
        nis: "2627002",
        full_name: "Budi Santoso",
        gender: "L",
        password: "rahasia-92",
      },
    ]);
  });

  it("skips blank rows and ignores empty headers", async () => {
    const rows = await readSpreadsheet(
      makeFile([
        ["nis", ""],
        ["", ""],
        ["2627003", ""],
      ]),
    );

    expect(rows).toEqual([{ nis: "2627003" }]);
  });

  it("returns an empty array for a file without rows", async () => {
    expect(await readSpreadsheet(makeFile([]))).toEqual([]);
  });
});
