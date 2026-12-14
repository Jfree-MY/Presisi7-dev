import type { WorkSheet } from "xlsx-js-style";
import { ensureContrast, mixHex, normalizeHex } from "../../lib/branding";
import { dataUrlToBytes, type RasterImage } from "../../lib/image";

export type XlsCell = string | number | null;
export type XlsLegendItem = string | { text: string; color?: string };
export type XlsColumnTint = { fill: string; color: string; bold?: boolean };

type XlsOptions = {
  fileName: string;
  sheetName: string;
  title: string;
  schoolName: string;
  themeColor?: string;
  schoolLogo?: RasterImage | null;
  meta: string[];
  legend: XlsLegendItem[];
  header: XlsCell[];
  rows: XlsCell[][];
  widths?: number[];
  leftColumns?: number[];
  columnTints?: Record<number, XlsColumnTint>;
  print?: {
    fitToWidth?: number;
    repeatColumns?: string;
  };
};

const BORDER = {
  top: { style: "thin", color: { rgb: "D1D5DB" } },
  bottom: { style: "thin", color: { rgb: "D1D5DB" } },
  left: { style: "thin", color: { rgb: "D1D5DB" } },
  right: { style: "thin", color: { rgb: "D1D5DB" } },
};

const XLSX_MIME = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

function baseStyle(overrides: Record<string, unknown> = {}) {
  return {
    alignment: { horizontal: "center", vertical: "center", wrapText: true },
    font: { name: "Calibri", sz: 11 },
    ...overrides,
  };
}

function leftStyle(overrides: Record<string, unknown> = {}) {
  return baseStyle({
    alignment: { horizontal: "left", vertical: "center", wrapText: true },
    ...overrides,
  });
}

function applyStyle(sheet: WorkSheet, address: string, style: Record<string, unknown>): void {
  const cell = sheet[address];
  if (cell) cell.s = style;
}

function tintStyle(
  style: Record<string, unknown>,
  tint: XlsColumnTint,
): Record<string, unknown> {
  const font = (style.font ?? {}) as Record<string, unknown>;
  return {
    ...style,
    font: {
      ...font,
      ...(tint.bold ? { bold: true } : {}),
      color: { rgb: tint.color },
    },
    fill: { patternType: "solid", fgColor: { rgb: tint.fill } },
  };
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

type PrintOptions = {
  schoolName: string;
  sheetName: string;
  titleRows: number;
  fitToWidth: number;
  repeatColumns?: string | undefined;
  logo?: { bytes: Uint8Array; width: number; height: number } | null;
};

const EMU_PER_PIXEL = 9525;
const LOGO_BOX_EMU = 640080;

function drawingXml(widthEmu: number, heightEmu: number): string {
  return [
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
    '<xdr:wsDr xmlns:xdr="http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing"',
    ' xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"',
    ' xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">',
    "<xdr:oneCellAnchor>",
    "<xdr:from><xdr:col>0</xdr:col><xdr:colOff>95250</xdr:colOff><xdr:row>0</xdr:row><xdr:rowOff>47625</xdr:rowOff></xdr:from>",
    `<xdr:ext cx="${widthEmu}" cy="${heightEmu}"/>`,
    "<xdr:pic><xdr:nvPicPr>",
    '<xdr:cNvPr id="2" name="Logo Sekolah"/>',
    '<xdr:cNvPicPr><a:picLocks noChangeAspect="1"/></xdr:cNvPicPr>',
    "</xdr:nvPicPr>",
    '<xdr:blipFill><a:blip r:embed="rId1"/><a:stretch><a:fillRect/></a:stretch></xdr:blipFill>',
    `<xdr:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${widthEmu}" cy="${heightEmu}"/></a:xfrm>`,
    '<a:prstGeom prst="rect"><a:avLst/></a:prstGeom></xdr:spPr>',
    "</xdr:pic><xdr:clientData/></xdr:oneCellAnchor></xdr:wsDr>",
  ].join("");
}

const DRAWING_RELS = [
  '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
  '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">',
  '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="../media/image1.png"/>',
  "</Relationships>",
].join("");

const DRAWING_OVERRIDE =
  '<Override PartName="/xl/drawings/drawing1.xml" ContentType="application/vnd.openxmlformats-officedocument.drawing+xml"/>';

function injectLogo(cfb: unknown, sheetXml: string, logo: NonNullable<PrintOptions["logo"]>): string {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const utils = (XLSX as unknown as { CFB: { utils: { cfb_add: (target: unknown, path: string, content: Uint8Array) => void } } }).CFB.utils;
  const encoder = new TextEncoder();
  const decoder = new TextDecoder("utf-8");

  const naturalWidth = Math.max(1, logo.width);
  const naturalHeight = Math.max(1, logo.height);
  const scale = Math.min(LOGO_BOX_EMU / naturalWidth, LOGO_BOX_EMU / naturalHeight) / EMU_PER_PIXEL;
  const widthEmu = Math.round(naturalWidth * scale * EMU_PER_PIXEL);
  const heightEmu = Math.round(naturalHeight * scale * EMU_PER_PIXEL);

  utils.cfb_add(cfb, "/xl/media/image1.png", logo.bytes);
  utils.cfb_add(cfb, "/xl/drawings/drawing1.xml", encoder.encode(drawingXml(widthEmu, heightEmu)));
  utils.cfb_add(cfb, "/xl/drawings/_rels/drawing1.xml.rels", encoder.encode(DRAWING_RELS));

  const cfbRead = cfb as {
    FullPaths: string[];
    FileIndex: Array<{ content: Uint8Array }>;
  };
  const relsPath = "Root Entry/xl/worksheets/_rels/sheet1.xml.rels";
  const relsIndex = cfbRead.FullPaths.indexOf(relsPath);
  const relationship =
    '<Relationship Id="rIdLogo1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/drawing" Target="../drawings/drawing1.xml"/>';
  if (relsIndex >= 0) {
    const entry = cfbRead.FileIndex[relsIndex];
    if (entry) {
      const xml = decoder.decode(entry.content);
      entry.content = encoder.encode(xml.replace("</Relationships>", `${relationship}</Relationships>`));
    }
  } else {
    utils.cfb_add(
      cfb,
      "/xl/worksheets/_rels/sheet1.xml.rels",
      encoder.encode(
        [
          '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
          '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">',
          relationship,
          "</Relationships>",
        ].join(""),
      ),
    );
  }

  const contentTypesPath = "Root Entry/[Content_Types].xml";
  const contentTypesIndex = cfbRead.FullPaths.indexOf(contentTypesPath);
  if (contentTypesIndex >= 0) {
    const entry = cfbRead.FileIndex[contentTypesIndex];
    if (entry) {
      const xml = decoder.decode(entry.content);
      if (!xml.includes("drawings/drawing1.xml")) {
        entry.content = encoder.encode(xml.replace("</Types>", `${DRAWING_OVERRIDE}</Types>`));
      }
    }
  }

  return sheetXml.replace("</worksheet>", '<drawing r:id="rIdLogo1"/></worksheet>');
}

function patchPrintSetup(data: ArrayBuffer, options: PrintOptions): Uint8Array {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const CFB = (XLSX as unknown as { CFB: any }).CFB;
  const cfb = CFB.read(new Uint8Array(data), { type: "array" });
  const entry = (path: string) => {
    const index = (cfb.FullPaths as string[]).indexOf(`Root Entry/${path}`);
    return index < 0 ? null : (cfb.FileIndex[index] as { content: Uint8Array });
  };

  const sheetEntry = entry("xl/worksheets/sheet1.xml");
  if (!sheetEntry) return new Uint8Array(data);
  const decoder = new TextDecoder("utf-8");
  const encoder = new TextEncoder();

  let sheetXml = decoder.decode(sheetEntry.content);
  const printBlock = [
    '<printOptions horizontalCentered="1"/>',
    '<pageMargins left="0.4" right="0.4" top="0.45" bottom="0.45" header="0.2" footer="0.2"/>',
    `<pageSetup paperSize="9" orientation="landscape" fitToWidth="${options.fitToWidth}" fitToHeight="0"/>`,
    `<headerFooter><oddFooter>&amp;L${escapeXml(options.schoolName)}&amp;R Halaman &amp;P dari &amp;N</oddFooter></headerFooter>`,
  ].join("");

  if (!sheetXml.includes("<sheetPr")) {
    sheetXml = sheetXml.replace(
      /<worksheet\b[^>]*>/,
      (tag) => `${tag}<sheetPr><pageSetUpPr fitToPage="1"/></sheetPr>`,
    );
  }

  if (sheetXml.includes("<ignoredErrors")) {
    sheetXml = sheetXml.replace("<ignoredErrors", `${printBlock}<ignoredErrors`);
  } else if (sheetXml.includes("<headerFooter")) {
    sheetXml = sheetXml.replace("<headerFooter", `${printBlock}<headerFooter`);
  } else {
    sheetXml = sheetXml.replace("</worksheet>", `${printBlock}</worksheet>`);
  }
  if (options.logo) {
    sheetXml = injectLogo(cfb, sheetXml, options.logo);
  }
  sheetEntry.content = encoder.encode(sheetXml);

  const workbookEntry = entry("xl/workbook.xml");
  if (workbookEntry) {
    let workbookXml = decoder.decode(workbookEntry.content);
    const quotedName = `'${options.sheetName.replace(/'/g, "''")}'`;
    const areas = [`${quotedName}!$1:$${options.titleRows}`];
    if (options.repeatColumns) areas.push(`${quotedName}!${options.repeatColumns}`);
    const definedNames = `<definedNames><definedName name="_xlnm.Print_Titles" localSheetId="0">${areas.join(",")}</definedName></definedNames>`;
    if (!workbookXml.includes("_xlnm.Print_Titles")) {
      if (workbookXml.includes("<calcPr")) {
        workbookXml = workbookXml.replace("<calcPr", `${definedNames}<calcPr`);
      } else {
        workbookXml = workbookXml.replace("</workbook>", `${definedNames}</workbook>`);
      }
      workbookEntry.content = encoder.encode(workbookXml);
    }
  }

  return CFB.write(cfb, { type: "array", fileType: "zip" }) as Uint8Array;
}

let XLSX: typeof import("xlsx-js-style");

async function ensureLibrary() {
  if (!XLSX) XLSX = await import("xlsx-js-style");
  return XLSX;
}

export async function downloadXls(options: XlsOptions): Promise<void> {
  const lib = await ensureLibrary();
  const legendItems = options.legend.map((item) =>
    typeof item === "string" ? { text: item } : item,
  );

  const hasLogo = Boolean(options.schoolLogo);
  const aoa: XlsCell[][] = hasLogo
    ? [[], [options.title], [options.schoolName]]
    : [[options.title], [options.schoolName]];
  const titleRow = hasLogo ? 1 : 0;
  const metaStartRow = aoa.length;
  for (const line of options.meta) aoa.push([line]);
  aoa.push([]);

  const headerRow = aoa.length;
  aoa.push(options.header);
  const firstDataRow = aoa.length;
  aoa.push(...options.rows);

  const legendStartRow = aoa.length + 1;
  aoa.push([]);
  aoa.push(["Keterangan:"]);
  for (const item of legendItems) aoa.push([item.text]);

  const sheet = lib.utils.aoa_to_sheet(aoa);
  const columnCount = Math.max(options.header.length, 2);
  const lastCol = columnCount - 1;
  const lastRow = aoa.length - 1;

  sheet["!cols"] = options.header.map((_, index) => ({
    wch: options.widths?.[index] ?? 12,
  }));

  const merges: Array<{ s: { r: number; c: number }; e: { r: number; c: number } }> = [];
  const mergeRow = (row: number) =>
    merges.push({ s: { r: row, c: 0 }, e: { r: row, c: lastCol } });

  mergeRow(titleRow);
  mergeRow(titleRow + 1);
  for (let row = metaStartRow; row < headerRow; row += 1) {
    if (aoa[row]?.length) mergeRow(row);
  }
  for (let row = legendStartRow; row <= lastRow; row += 1) {
    if (aoa[row]?.length) mergeRow(row);
  }

  const theme = normalizeHex(options.themeColor) ?? "#0F766E";
  const titleColor = ensureContrast(theme, "#FFFFFF", 4.5).slice(1);
  const headerFill = mixHex(theme, "#FFFFFF", 0.88).slice(1);

  sheet["!merges"] = merges;
  sheet["!rows"] = aoa.map((row) => ({ hpt: row.length ? 18 : 8 }));
  if (hasLogo) sheet["!rows"][0] = { hpt: 58 };
  sheet["!rows"][titleRow] = { hpt: 28 };
  sheet["!rows"][headerRow] = { hpt: 24 };

  const titleCell = lib.utils.encode_cell({ r: titleRow, c: 0 });
  const schoolCell = lib.utils.encode_cell({ r: titleRow + 1, c: 0 });
  applyStyle(
    sheet,
    titleCell,
    baseStyle({ font: { name: "Calibri", sz: 14, bold: true, color: { rgb: titleColor } } }),
  );
  applyStyle(
    sheet,
    schoolCell,
    baseStyle({ font: { name: "Calibri", sz: 12, bold: true, color: { rgb: titleColor } } }),
  );

  for (let row = metaStartRow; row < headerRow; row += 1) {
    if (!aoa[row]?.length) continue;
    applyStyle(sheet, `A${row + 1}`, leftStyle());
  }

  for (let col = 0; col < columnCount; col += 1) {
    const headerStyle = baseStyle({
      font: { name: "Calibri", sz: 11, bold: true },
      fill: { patternType: "solid", fgColor: { rgb: headerFill } },
      border: BORDER,
    });
    const tint = options.columnTints?.[col];
    applyStyle(
      sheet,
      lib.utils.encode_cell({ r: headerRow, c: col }),
      tint ? tintStyle(headerStyle, tint) : headerStyle,
    );
  }

  const leftColumns = new Set(options.leftColumns ?? []);
  for (let row = firstDataRow; row < legendStartRow; row += 1) {
    for (let col = 0; col < columnCount; col += 1) {
      let style: Record<string, unknown> = leftColumns.has(col)
        ? leftStyle({ border: BORDER })
        : baseStyle({ border: BORDER });
      const tint = options.columnTints?.[col];
      if (tint) style = tintStyle(style, tint);
      applyStyle(sheet, lib.utils.encode_cell({ r: row, c: col }), style);
    }
  }

  applyStyle(sheet, `A${legendStartRow + 1}`, leftStyle({ font: { name: "Calibri", sz: 11, bold: true } }));
  legendItems.forEach((item, index) => {
    const row = legendStartRow + 1 + index;
    applyStyle(
      sheet,
      `A${row + 1}`,
      leftStyle({
        font: {
          name: "Calibri",
          sz: 11,
          ...(item.color ? { color: { rgb: item.color } } : {}),
        },
      }),
    );
  });

  const workbook = lib.utils.book_new();
  lib.utils.book_append_sheet(workbook, sheet, options.sheetName.slice(0, 31));

  const buffer = lib.write(workbook, { bookType: "xlsx", type: "array", cellStyles: true }) as ArrayBuffer;
  const logoBytes = options.schoolLogo ? dataUrlToBytes(options.schoolLogo.dataUrl) : null;
  const configured = patchPrintSetup(buffer, {
    schoolName: options.schoolName,
    sheetName: options.sheetName.slice(0, 31),
    titleRows: headerRow + 1,
    fitToWidth: options.print?.fitToWidth ?? 1,
    repeatColumns: options.print?.repeatColumns,
    logo:
      options.schoolLogo && logoBytes
        ? { bytes: logoBytes, width: options.schoolLogo.width, height: options.schoolLogo.height }
        : null,
  });

  const blob = new Blob([configured as unknown as BlobPart], { type: XLSX_MIME });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = options.fileName;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
