import type { WorkSheet } from "xlsx-js-style";
import { normalizeHex, readableOn } from "../../lib/branding";
import { dataUrlToBytes, type RasterImage } from "../../lib/image";
import type { ReportSignature } from "./signature";

export type XlsCell = string | number | null;
export type XlsLegendItem = string | { text: string; color?: string };
export type XlsColumnTint = { fill: string; color: string; bold?: boolean };

export type XlsSummary = {
  header: XlsCell[];
  rows: XlsCell[][];
  leftColumns?: number[];
};

type XlsOptions = {
  fileName: string;
  sheetName: string;
  title: string;
  schoolName: string;
  themeColor?: string;
  schoolLogo?: RasterImage | null;
  meta: string[];
  note?: string;
  legend?: XlsLegendItem[];
  summary?: XlsSummary;
  header: XlsCell[];
  rows: XlsCell[][];
  widths?: number[];
  leftColumns?: number[];
  columnTints?: Record<number, XlsColumnTint>;
  tintHeader?: boolean;
  signature?: ReportSignature;
  print?: {
    fitToWidth?: number;
    repeatColumns?: string;
  };
};

const BORDER = {
  top: { style: "thin", color: { rgb: "CBD5E1" } },
  bottom: { style: "thin", color: { rgb: "CBD5E1" } },
  left: { style: "thin", color: { rgb: "CBD5E1" } },
  right: { style: "thin", color: { rgb: "CBD5E1" } },
};

const BODY_TEXT_COLOR = "1E293B";
const LEGEND_COLOR = "475569";
const LEGEND_DANGER_COLOR = "B91C1C";

const XLSX_MIME = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

function baseStyle(overrides: Record<string, unknown> = {}) {
  return {
    alignment: { horizontal: "center", vertical: "center", wrapText: false },
    font: { name: "Calibri", sz: 11 },
    ...overrides,
  };
}

function leftStyle(overrides: Record<string, unknown> = {}) {
  return baseStyle({
    alignment: { horizontal: "left", vertical: "center", wrapText: false },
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

type SignatureBlock = { start: number; end: number };

const SIGNATURE_EMPTY_NAME = "............................";
const SIGNATURE_EMPTY_NIP = "NIP ............................";

function threeColumnBlocks(widths: number[]): SignatureBlock[] {
  if (widths.length < 3) {
    const last = Math.max(0, widths.length - 1);
    return [
      { start: 0, end: 0 },
      { start: 0, end: 0 },
      { start: last, end: last },
    ];
  }
  const weights = widths.map((width) => Math.max(1, width));
  const total = weights.reduce((sum, width) => sum + width, 0);
  const last = widths.length - 1;
  const cutAt = (fraction: number) => {
    let acc = 0;
    for (let index = 0; index < weights.length; index += 1) {
      acc += weights[index] ?? 1;
      if (acc >= total * fraction) return index;
    }
    return last - 1;
  };
  const cut1 = Math.min(Math.max(cutAt(0.46), 0), last - 2);
  const cut2 = Math.min(Math.max(cutAt(0.8), cut1 + 1), last - 1);
  return [
    { start: 0, end: cut1 },
    { start: cut1 + 1, end: cut2 },
    { start: cut2 + 1, end: last },
  ];
}

function centeredSignatureBlock(widths: number[]): SignatureBlock {
  const weights = widths.map((width) => Math.max(1, width));
  const total = weights.reduce((sum, width) => sum + width, 0);
  let running = 0;
  let start = 0;
  for (let index = 0; index < weights.length; index += 1) {
    const next = running + (weights[index] ?? 1);
    if (next >= total * 0.32) {
      start = index;
      break;
    }
    running = next;
  }
  running = 0;
  let end = weights.length - 1;
  for (let index = 0; index < weights.length; index += 1) {
    running += weights[index] ?? 1;
    if (running >= total * 0.68) {
      end = index;
      break;
    }
  }
  return { start, end: Math.max(start, end) };
}

function signatureName(signature: ReportSignature, index: number): string {
  const name = [signature.studentAffairsName, signature.tuName, signature.principalName][
    index
  ]?.trim();
  return name || SIGNATURE_EMPTY_NAME;
}

function signatureNip(signature: ReportSignature, index: number): string {
  const nip = [signature.studentAffairsNip, signature.tuNip, signature.principalNip][
    index
  ]?.trim();
  return nip ? `NIP ${nip}` : SIGNATURE_EMPTY_NIP;
}

function underlineWidthName(name: string, nip: string): string {
  if (typeof document === "undefined") return name;
  if (typeof navigator !== "undefined" && /jsdom/i.test(navigator.userAgent)) return name;
  const canvas = document.createElement("canvas");
  const context = canvas.getContext("2d");
  if (!context) return name;
  context.font = "11pt Calibri";
  const nameWidth = context.measureText(name).width;
  const targetWidth = context.measureText(nip).width;
  const spaceWidth = context.measureText("\u00A0").width;
  if (!spaceWidth || nameWidth >= targetWidth) return name;
  const count = Math.round((targetWidth - nameWidth) / spaceWidth);
  return count > 0 ? `${name}${"\u00A0".repeat(count)}` : name;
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
  const legendItems = (options.legend ?? []).map((item) =>
    typeof item === "string" ? { text: item, color: undefined } : item,
  );
  const columnCount = Math.max(options.header.length, 2);
  const lastCol = columnCount - 1;
  const columnWidths = options.header.map((_, index) => options.widths?.[index] ?? 12);

  const hasLogo = Boolean(options.schoolLogo);
  const aoa: XlsCell[][] = [];
  if (hasLogo) aoa.push([]);
  const titleRow = aoa.length;
  aoa.push([options.title]);
  const schoolRow = aoa.length;
  aoa.push([options.schoolName]);
  const accentRow = aoa.length;
  aoa.push(Array.from({ length: columnCount }, () => ""));
  const metaStartRow = aoa.length;
  for (const line of options.meta) aoa.push([line]);
  let noteRow = -1;
  if (options.note) {
    noteRow = aoa.length;
    aoa.push([options.note]);
  }
  aoa.push([]);

  let summaryHeaderRow = -1;
  let summaryEndRow = -1;
  let summarySpan = 1;
  if (options.summary && options.summary.header.length > 0) {
    const summaryColumns = options.summary.header.length;
    summarySpan = Math.max(1, columnCount - (summaryColumns - 1));
    const mapSummaryRow = (values: XlsCell[]): XlsCell[] => {
      const row: XlsCell[] = Array.from({ length: columnCount }, () => "");
      values.forEach((value, index) => {
        const target = index === 0 ? 0 : summarySpan + index - 1;
        if (target < columnCount) row[target] = value;
      });
      return row;
    };
    summaryHeaderRow = aoa.length;
    aoa.push(mapSummaryRow(options.summary.header));
    for (const row of options.summary.rows) aoa.push(mapSummaryRow(row));
    summaryEndRow = aoa.length - 1;
    aoa.push([]);
  }

  const headerRow = aoa.length;
  aoa.push(options.header);
  const firstDataRow = aoa.length;
  aoa.push(...options.rows);
  const lastDataRow = aoa.length - 1;
  aoa.push([]);

  const normalLegend = legendItems.filter((item) => !item.color).map((item) => item.text);
  const dangerLegend = legendItems.filter((item) => Boolean(item.color));
  let legendNormalRow = -1;
  let legendDangerRow = -1;
  if (normalLegend.length > 0) {
    legendNormalRow = aoa.length;
    aoa.push([normalLegend.join("    ")]);
  }
  if (dangerLegend.length > 0) {
    legendDangerRow = aoa.length;
    aoa.push([dangerLegend.map((item) => item.text).join("    ")]);
  }

  let signaturePlaceRow = -1;
  let signatureTopTitleRow = -1;
  let signatureTopSpaceRow = -1;
  let signatureTopNameRow = -1;
  let signatureTopNipRow = -1;
  let signatureCenterGivenRow = -1;
  let signatureCenterTitleRow = -1;
  let signatureCenterSpaceRow = -1;
  let signatureCenterNameRow = -1;
  let signatureCenterNipRow = -1;
  let signatureBlocks: SignatureBlock[] = [];

  if (options.signature) {
    const signature = options.signature;
    signatureBlocks = threeColumnBlocks(columnWidths);
    const leftBlock = signatureBlocks[0];
    const centeredBlock = centeredSignatureBlock(columnWidths);
    const rightBlock = signatureBlocks[2];
    const emptyRow = () => Array.from({ length: columnCount }, () => "");

    aoa.push([]);
    signaturePlaceRow = aoa.length;
    const placeRow = emptyRow();
    if (rightBlock) {
      placeRow[rightBlock.start] = [signature.place.trim(), signature.date.trim()]
        .filter(Boolean)
        .join(", ");
    }
    aoa.push(placeRow);

    signatureTopTitleRow = aoa.length;
    const titleSignRow = emptyRow();
    if (leftBlock) titleSignRow[leftBlock.start] = "Wakil Kepala Bidang Kesiswaan,";
    if (rightBlock) titleSignRow[rightBlock.start] = "Staf TU/Petugas Kesiswaan,";
    aoa.push(titleSignRow);

    signatureTopSpaceRow = aoa.length;
    aoa.push([]);

    signatureTopNameRow = aoa.length;
    const nameRow = emptyRow();
    if (leftBlock) {
      nameRow[leftBlock.start] = underlineWidthName(
        signatureName(signature, 0),
        signatureNip(signature, 0),
      );
    }
    if (rightBlock) {
      nameRow[rightBlock.start] = underlineWidthName(
        signatureName(signature, 1),
        signatureNip(signature, 1),
      );
    }
    aoa.push(nameRow);

    signatureTopNipRow = aoa.length;
    const nipRow = emptyRow();
    if (leftBlock) nipRow[leftBlock.start] = signatureNip(signature, 0);
    if (rightBlock) nipRow[rightBlock.start] = signatureNip(signature, 1);
    aoa.push(nipRow);
    aoa.push([]);

    signatureCenterGivenRow = aoa.length;
    const givenRow = emptyRow();
    givenRow[centeredBlock.start] = "Mengetahui,";
    aoa.push(givenRow);

    signatureCenterTitleRow = aoa.length;
    const centerTitleRow = emptyRow();
    centerTitleRow[centeredBlock.start] = "Kepala Sekolah";
    aoa.push(centerTitleRow);

    signatureCenterSpaceRow = aoa.length;
    aoa.push([]);

    signatureCenterNameRow = aoa.length;
    const centerNameRow = emptyRow();
    centerNameRow[centeredBlock.start] = underlineWidthName(
      signatureName(signature, 2),
      signatureNip(signature, 2),
    );
    aoa.push(centerNameRow);

    signatureCenterNipRow = aoa.length;
    const centerNipRow = emptyRow();
    centerNipRow[centeredBlock.start] = signatureNip(signature, 2);
    aoa.push(centerNipRow);
    aoa.push([]);
  }

  const sheet = lib.utils.aoa_to_sheet(aoa);

  sheet["!cols"] = columnWidths.map((width) => ({ wch: width }));

  const merges: Array<{ s: { r: number; c: number }; e: { r: number; c: number } }> = [];
  const mergeRow = (row: number) =>
    merges.push({ s: { r: row, c: 0 }, e: { r: row, c: lastCol } });
  const mergeBlock = (row: number, block: SignatureBlock) => {
    if (block.end <= block.start) return;
    merges.push({ s: { r: row, c: block.start }, e: { r: row, c: block.end } });
  };

  mergeRow(titleRow);
  mergeRow(schoolRow);
  for (let row = metaStartRow; row < headerRow; row += 1) {
    if (aoa[row]?.length === 1) mergeRow(row);
  }
  if (summaryHeaderRow >= 0 && summarySpan > 1) {
    for (let row = summaryHeaderRow; row <= summaryEndRow; row += 1) {
      merges.push({
        s: { r: row, c: 0 },
        e: { r: row, c: summarySpan - 1 },
      });
    }
  }
  if (options.signature && signatureBlocks.length === 3) {
    const [leftBlock, , rightBlock] = signatureBlocks;
    const centeredBlock = centeredSignatureBlock(columnWidths);
    if (rightBlock) mergeBlock(signaturePlaceRow, rightBlock);
    for (const block of [leftBlock, rightBlock]) {
      if (!block) continue;
      for (const row of [
        signatureTopTitleRow,
        signatureTopNameRow,
        signatureTopNipRow,
      ]) {
        mergeBlock(row, block);
      }
    }
    for (const row of [
      signatureCenterGivenRow,
      signatureCenterTitleRow,
      signatureCenterNameRow,
      signatureCenterNipRow,
    ]) {
      mergeBlock(row, centeredBlock);
    }
  }

  const theme = normalizeHex(options.themeColor) ?? "#0F766E";
  const headerFill = theme.slice(1);
  const headerText = readableOn(theme).slice(1);

  sheet["!merges"] = merges;
  sheet["!rows"] = aoa.map((row) => ({ hpt: row.length ? 18 : 8 }));
  if (hasLogo) sheet["!rows"][0] = { hpt: 58 };
  sheet["!rows"][accentRow] = { hpt: 5 };
  sheet["!rows"][titleRow] = { hpt: 26 };
  sheet["!rows"][schoolRow] = { hpt: 18 };
  sheet["!rows"][headerRow] = { hpt: 22 };
  if (summaryHeaderRow >= 0) sheet["!rows"][summaryHeaderRow] = { hpt: 22 };
  if (signatureTopTitleRow >= 0) sheet["!rows"][signatureTopTitleRow] = { hpt: 20 };
  if (signatureTopSpaceRow >= 0) sheet["!rows"][signatureTopSpaceRow] = { hpt: 42 };
  if (signatureCenterSpaceRow >= 0) sheet["!rows"][signatureCenterSpaceRow] = { hpt: 42 };

  applyStyle(
    sheet,
    lib.utils.encode_cell({ r: titleRow, c: 0 }),
    baseStyle({ font: { name: "Calibri", sz: 14, bold: true, color: { rgb: "000000" } } }),
  );
  applyStyle(
    sheet,
    lib.utils.encode_cell({ r: schoolRow, c: 0 }),
    baseStyle({ font: { name: "Calibri", sz: 11, bold: true, color: { rgb: "000000" } } }),
  );
  for (let col = 0; col < columnCount; col += 1) {
    applyStyle(
      sheet,
      lib.utils.encode_cell({ r: accentRow, c: col }),
      baseStyle({
        border: { bottom: { style: "medium", color: { rgb: headerFill } } },
      }),
    );
  }

  for (let row = metaStartRow; row < metaStartRow + options.meta.length; row += 1) {
    applyStyle(
      sheet,
      `A${row + 1}`,
      leftStyle({ font: { name: "Calibri", sz: 9, color: { rgb: "000000" } } }),
    );
  }
  if (noteRow >= 0) {
    applyStyle(
      sheet,
      `A${noteRow + 1}`,
      leftStyle({ font: { name: "Calibri", sz: 9, color: { rgb: LEGEND_DANGER_COLOR } } }),
    );
  }
  if (legendNormalRow >= 0) {
    applyStyle(
      sheet,
      `A${legendNormalRow + 1}`,
      leftStyle({ font: { name: "Calibri", sz: 9, color: { rgb: LEGEND_COLOR } } }),
    );
  }
  if (legendDangerRow >= 0) {
    const color = dangerLegend[0]?.color ?? LEGEND_DANGER_COLOR;
    applyStyle(
      sheet,
      `A${legendDangerRow + 1}`,
      leftStyle({ font: { name: "Calibri", sz: 9, color: { rgb: color } } }),
    );
  }

  if (summaryHeaderRow >= 0 && options.summary) {
    const summaryLeft = new Set(options.summary.leftColumns ?? []);
    for (let row = summaryHeaderRow; row <= summaryEndRow; row += 1) {
      const isHeader = row === summaryHeaderRow;
      for (let col = 0; col < columnCount; col += 1) {
        const summaryIndex = col < summarySpan ? 0 : col - summarySpan + 1;
        const isLeft = !isHeader && summaryLeft.has(summaryIndex);
        const style = baseStyle({
          alignment: {
            horizontal: isLeft ? "left" : "center",
            vertical: "center",
            wrapText: false,
          },
          font: isHeader
            ? { name: "Calibri", sz: 10, bold: true, color: { rgb: headerText } }
            : { name: "Calibri", sz: 10, color: { rgb: BODY_TEXT_COLOR } },
          ...(isHeader ? { fill: { patternType: "solid", fgColor: { rgb: headerFill } } } : {}),
          border: BORDER,
        });
        applyStyle(sheet, lib.utils.encode_cell({ r: row, c: col }), style);
      }
    }
  }

  for (let col = 0; col < columnCount; col += 1) {
    const headerStyle = baseStyle({
      font: { name: "Calibri", sz: 10, bold: true, color: { rgb: headerText } },
      fill: { patternType: "solid", fgColor: { rgb: headerFill } },
      border: BORDER,
    });
    const tint = options.tintHeader ? options.columnTints?.[col] : undefined;
    applyStyle(
      sheet,
      lib.utils.encode_cell({ r: headerRow, c: col }),
      tint ? tintStyle(headerStyle, tint) : headerStyle,
    );
  }

  const leftColumns = new Set(options.leftColumns ?? []);
  for (let row = firstDataRow; row <= lastDataRow; row += 1) {
    for (let col = 0; col < columnCount; col += 1) {
      const base = leftColumns.has(col) ? leftStyle : baseStyle;
      let style: Record<string, unknown> = base({
        border: BORDER,
        font: { name: "Calibri", sz: 10, color: { rgb: BODY_TEXT_COLOR } },
      });
      const tint = options.columnTints?.[col];
      if (tint) style = tintStyle(style, tint);
      applyStyle(sheet, lib.utils.encode_cell({ r: row, c: col }), style);
    }
  }

  if (options.signature && signatureBlocks.length === 3) {
    const cell = (row: number, col: number) => lib.utils.encode_cell({ r: row, c: col });
    const [leftBlock, , rightBlock] = signatureBlocks;
    const centeredBlock = centeredSignatureBlock(columnWidths);
    const plainStyle = baseStyle({
      alignment: { horizontal: "left", vertical: "center", wrapText: false },
      font: { name: "Calibri", sz: 11 },
    });
    const nameStyle = baseStyle({
      alignment: { horizontal: "left", vertical: "center", wrapText: false },
      font: { name: "Calibri", sz: 11, underline: true },
    });
    const centerPlainStyle = baseStyle({
      alignment: { horizontal: "center", vertical: "center", wrapText: false },
      font: { name: "Calibri", sz: 11 },
    });
    const centerNameStyle = baseStyle({
      alignment: { horizontal: "center", vertical: "center", wrapText: false },
      font: { name: "Calibri", sz: 11, underline: true },
    });
    const leftPlainStyle = baseStyle({
      alignment: { horizontal: "left", vertical: "center", wrapText: false, indent: 1 },
      font: { name: "Calibri", sz: 11 },
    });
    const leftNameStyle = baseStyle({
      alignment: { horizontal: "left", vertical: "center", wrapText: false, indent: 1 },
      font: { name: "Calibri", sz: 11, underline: true },
    });
    if (rightBlock) {
      applyStyle(sheet, cell(signaturePlaceRow, rightBlock.start), plainStyle);
      applyStyle(sheet, cell(signatureTopTitleRow, rightBlock.start), plainStyle);
      applyStyle(sheet, cell(signatureTopNameRow, rightBlock.start), nameStyle);
      applyStyle(sheet, cell(signatureTopNipRow, rightBlock.start), plainStyle);
    }
    if (leftBlock) {
      applyStyle(sheet, cell(signatureTopTitleRow, leftBlock.start), leftPlainStyle);
      applyStyle(sheet, cell(signatureTopNameRow, leftBlock.start), leftNameStyle);
      applyStyle(sheet, cell(signatureTopNipRow, leftBlock.start), leftPlainStyle);
    }
    applyStyle(sheet, cell(signatureCenterGivenRow, centeredBlock.start), centerPlainStyle);
    applyStyle(sheet, cell(signatureCenterTitleRow, centeredBlock.start), centerPlainStyle);
    applyStyle(sheet, cell(signatureCenterNameRow, centeredBlock.start), centerNameStyle);
    applyStyle(sheet, cell(signatureCenterNipRow, centeredBlock.start), centerPlainStyle);
  }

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
