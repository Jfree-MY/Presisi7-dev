import type { jsPDF } from "jspdf";
import type { UserOptions } from "jspdf-autotable";
import { hexToRgb, normalizeHex, readableOn } from "../../lib/branding";
import type { DailyReportRow, MonthlyReportRow, RecapRow } from "./queries";
import {
  STATUS_ORDER,
  dayDate,
  formatRate,
  isWeekend,
  statusLabels,
  statusShort,
} from "./status";
import type { ReportSignature } from "./signature";

type JsPdf = jsPDF;

type PdfHeader = {
  title: string;
  school: string;
  meta: string[];
  note?: string;
  logo: string | null;
  accent: string;
};

const PAGE_MARGIN = 12;
const PAGE_BOTTOM_LIMIT = 11;
const TABLE_MARGIN = {
  left: PAGE_MARGIN,
  right: PAGE_MARGIN,
  top: PAGE_MARGIN,
  bottom: PAGE_MARGIN,
};
const SIGNATURE_LEFT_INSET = 8;
const SIGNATURE_TITLE_GAP = 5.2;
const SIGNATURE_NAME_SPACE = 22;
const SIGNATURE_LINE = 4.2;
const SIGNATURE_NIP_GAP = 4.6;
const SIGNATURE_CENTER_SPACE = 18;
const SIGNATURE_CENTER_TITLE_GAP = 5.2;
const SIGNATURE_CENTER_NAME_SPACE = 27;

function drawHeader(doc: JsPdf, header: PdfHeader): number {
  const width = doc.internal.pageSize.getWidth();
  if (header.logo) {
    try {
      const props = doc.getImageProperties(header.logo);
      const maxSide = 15;
      const ratio = props.width / Math.max(1, props.height);
      const logoWidth = ratio >= 1 ? maxSide : maxSide * ratio;
      const logoHeight = ratio >= 1 ? maxSide / ratio : maxSide;
      doc.addImage(header.logo, "PNG", PAGE_MARGIN, 7.5, logoWidth, logoHeight);
    } catch {
      // A missing or unreadable logo must not block the report itself.
    }
  }

  doc.setFont("helvetica", "bold");
  doc.setFontSize(14);
  doc.text(header.title, width / 2, 13, { align: "center" });
  doc.setFontSize(11);
  doc.text(header.school, width / 2, 19, { align: "center" });

  if (header.accent) {
    const [r, g, b] = hexToRgb(header.accent);
    doc.setDrawColor(r, g, b);
    doc.setLineWidth(0.5);
    doc.line(PAGE_MARGIN, 23.5, width - PAGE_MARGIN, 23.5);
  }

  doc.setFont("helvetica", "normal");
  doc.setFontSize(9);
  let y = 27;
  for (const line of header.meta) {
    doc.text(line, PAGE_MARGIN, y);
    y += 4.6;
  }
  if (header.note) {
    doc.setTextColor(185, 28, 28);
    doc.text(header.note, PAGE_MARGIN, y);
    doc.setTextColor(0, 0, 0);
    y += 4.6;
  }
  return y + 1;
}

type LegendItem = { text: string; danger?: boolean };

function drawLegend(doc: JsPdf, startY: number, items: LegendItem[]): number {
  doc.setFont("helvetica", "normal");
  doc.setFontSize(7.5);
  const maxX = doc.internal.pageSize.getWidth() - PAGE_MARGIN;
  let x = PAGE_MARGIN;
  let y = startY;
  for (const item of items) {
    const width = doc.getTextWidth(item.text) + 5;
    if (x + width > maxX) {
      x = PAGE_MARGIN;
      y += 4.2;
    }
    const rgb = (item.danger ? [185, 28, 28] : [71, 85, 105]) as [number, number, number];
    doc.setTextColor(...rgb);
    doc.text(item.text, x, y);
    x += width;
  }
  doc.setTextColor(0, 0, 0);
  return y;
}

function measureLegendHeight(doc: JsPdf, items: LegendItem[]): number {
  doc.setFont("helvetica", "normal");
  doc.setFontSize(7.5);
  const maxX = doc.internal.pageSize.getWidth() - PAGE_MARGIN;
  let x = PAGE_MARGIN;
  let lines = 1;
  for (const item of items) {
    const width = doc.getTextWidth(item.text) + 5;
    if (x + width > maxX) {
      x = PAGE_MARGIN;
      lines += 1;
    }
    x += width;
  }
  return (lines - 1) * 4.2;
}

type SignatureColumns = {
  leftX: number;
  rightX: number;
  leftWidth: number;
  centerWidth: number;
  rightWidth: number;
};

function signatureColumns(doc: JsPdf): SignatureColumns {
  const contentWidth = doc.internal.pageSize.getWidth() - PAGE_MARGIN * 2;
  const leftX = PAGE_MARGIN + SIGNATURE_LEFT_INSET;
  const centerX = PAGE_MARGIN + contentWidth * 0.46;
  const rightX = PAGE_MARGIN + contentWidth * 0.8;
  return {
    leftX,
    rightX,
    leftWidth: Math.max(20, centerX - leftX - 6),
    centerWidth: Math.max(20, rightX - centerX - 6),
    rightWidth: Math.max(20, PAGE_MARGIN + contentWidth - rightX),
  };
}

function signatureTextLines(doc: JsPdf, text: string, width: number): string[] {
  doc.setFont("helvetica", "normal");
  doc.setFontSize(9);
  return doc.splitTextToSize(text, width) as string[];
}

function signatureBlockHeight(doc: JsPdf, signature: ReportSignature): number {
  const cols = signatureColumns(doc);
  const leftName = signature.studentAffairsName.trim() || "............................";
  const rightName = signature.tuName.trim() || "............................";
  const centerName = signature.principalName.trim() || "............................";
  const topLines = Math.max(
    signatureTextLines(doc, leftName, cols.leftWidth).length,
    signatureTextLines(doc, rightName, cols.rightWidth).length,
  );
  const centerLines = signatureTextLines(doc, centerName, cols.centerWidth).length;
  return (
    SIGNATURE_TITLE_GAP +
    SIGNATURE_NAME_SPACE +
    (topLines - 1) * SIGNATURE_LINE +
    SIGNATURE_CENTER_SPACE +
    SIGNATURE_CENTER_NAME_SPACE +
    (centerLines - 1) * SIGNATURE_LINE +
    SIGNATURE_NIP_GAP +
    2
  );
}

function drawSignatures(doc: JsPdf, signature: ReportSignature, startY: number): void {
  const cols = signatureColumns(doc);
  let y = startY;

  const drawText = (
    x: number,
    maxWidth: number,
    text: string,
    topY: number,
    underlineWidth?: number,
  ): number => {
    const lines = signatureTextLines(doc, text, maxWidth);
    lines.forEach((line, index) => {
      const lineY = topY + index * SIGNATURE_LINE;
      doc.text(line, x, lineY);
      if (underlineWidth) {
        doc.setLineWidth(0.4);
        doc.line(x, lineY + 1.2, x + underlineWidth, lineY + 1.2);
      }
    });
    return lines.length;
  };
  const nipTop = (topY: number, nameLines: number) =>
    topY + (Math.max(1, nameLines) - 1) * SIGNATURE_LINE + SIGNATURE_NIP_GAP;
  const nameText = (value: string) => value.trim() || "............................";
  const nipText = (value: string) =>
    value.trim() ? `NIP ${value.trim()}` : "NIP ............................";
  const underlineFor = (nip: string, maxWidth: number) => {
    doc.setFont("helvetica", "normal");
    doc.setFontSize(9);
    return Math.min(doc.getTextWidth(nip), maxWidth);
  };

  const placeDate = [signature.place.trim(), signature.date.trim()].filter(Boolean).join(", ");
  if (placeDate) drawText(cols.rightX, cols.rightWidth, placeDate, y);

  const titleY = y + SIGNATURE_TITLE_GAP;
  drawText(cols.leftX, cols.leftWidth, "Wakil Kepala Bidang Kesiswaan,", titleY);
  drawText(cols.rightX, cols.rightWidth, "Staf TU/Petugas Kesiswaan,", titleY);

  const nameTop = titleY + SIGNATURE_NAME_SPACE;
  const leftName = nameText(signature.studentAffairsName);
  const rightName = nameText(signature.tuName);
  const leftNip = nipText(signature.studentAffairsNip);
  const rightNip = nipText(signature.tuNip);

  const leftLines = drawText(
    cols.leftX,
    cols.leftWidth,
    leftName,
    nameTop,
    underlineFor(leftNip, cols.leftWidth),
  );
  drawText(cols.leftX, cols.leftWidth, leftNip, nipTop(nameTop, leftLines));
  const rightLines = drawText(
    cols.rightX,
    cols.rightWidth,
    rightName,
    nameTop,
    underlineFor(rightNip, cols.rightWidth),
  );
  drawText(cols.rightX, cols.rightWidth, rightNip, nipTop(nameTop, rightLines));

  const pageWidth = doc.internal.pageSize.getWidth();
  const centerName = nameText(signature.principalName);
  const centerNip = nipText(signature.principalNip);
  const centerNameLines = signatureTextLines(doc, centerName, cols.centerWidth);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(9);
  const centerBlockWidth = Math.min(
    cols.centerWidth,
    Math.max(
      doc.getTextWidth("Mengetahui,"),
      doc.getTextWidth("Kepala Sekolah"),
      doc.getTextWidth(centerNip),
      ...centerNameLines.map((line) => doc.getTextWidth(line)),
    ),
  );
  const centerLeftX = Math.max(PAGE_MARGIN, pageWidth / 2 - centerBlockWidth / 2);

  const centerTop =
    nameTop + (Math.max(leftLines, rightLines) - 1) * SIGNATURE_LINE + SIGNATURE_CENTER_SPACE;
  drawText(centerLeftX, cols.centerWidth, "Mengetahui,", centerTop);
  drawText(
    centerLeftX,
    cols.centerWidth,
    "Kepala Sekolah",
    centerTop + SIGNATURE_CENTER_TITLE_GAP,
  );

  const centerNameTop = centerTop + SIGNATURE_CENTER_NAME_SPACE;
  const centerLines = drawText(
    centerLeftX,
    cols.centerWidth,
    centerName,
    centerNameTop,
    underlineFor(centerNip, cols.centerWidth),
  );
  drawText(centerLeftX, cols.centerWidth, centerNip, nipTop(centerNameTop, centerLines));
}

type TableRow = (string | number)[][];
type AutoTableFn = (doc: JsPdf, options: UserOptions) => void;
type TableBuilder = (body: TableRow) => UserOptions;

function drawTable(
  doc: JsPdf,
  autoTable: AutoTableFn,
  createScratchDoc: () => JsPdf,
  startY: number,
  body: TableRow,
  build: TableBuilder,
  neededBelow: number,
): void {
  if (neededBelow <= 0 || body.length === 0) {
    autoTable(doc, { ...build(body), startY, margin: TABLE_MARGIN });
    return;
  }

  const pageHeight = doc.internal.pageSize.getHeight();
  const rowHeights = body.map(() => 0);
  let headHeight = 0;
  autoTable(createScratchDoc(), {
    ...build(body),
    startY: PAGE_MARGIN,
    margin: TABLE_MARGIN,
    didDrawCell: (data) => {
      if (data.section === "head" && data.column.index === 0) {
        headHeight = Math.max(headHeight, data.row.height);
      } else if (data.section === "body" && data.column.index === 0) {
        rowHeights[data.row.index] = data.row.height;
      }
    },
  });

  const pages: number[][] = [];
  let current: number[] = [];
  let cursorY = startY + headHeight;
  const contentBottom = pageHeight - TABLE_MARGIN.bottom;
  rowHeights.forEach((height, index) => {
    if (current.length > 0 && cursorY + height > contentBottom) {
      pages.push(current);
      current = [];
      cursorY = TABLE_MARGIN.top + headHeight;
    }
    current.push(index);
    cursorY += height;
  });
  if (current.length > 0) pages.push(current);
  if (pages.length === 0) {
    autoTable(doc, { ...build(body), startY, margin: TABLE_MARGIN });
    return;
  }

  const limit = pageHeight - neededBelow - PAGE_BOTTOM_LIMIT;
  const pageEnd = (pageIndex: number, rows: number[]) => {
    const top = pageIndex === 0 ? startY : TABLE_MARGIN.top;
    const rowsHeight = rows.reduce((sum, index) => sum + (rowHeights[index] ?? 0), 0);
    return top + headHeight + rowsHeight;
  };
  const lastIndex = pages.length - 1;
  const lastRows = pages[lastIndex] ?? [];
  let split = false;
  if (pageEnd(lastIndex, lastRows) > limit && lastRows.length > 1) {
    const remaining = [...lastRows];
    const moved: number[] = [];
    while (remaining.length > 1) {
      const index = remaining.pop();
      if (index === undefined) break;
      moved.unshift(index);
      const movedHeight = moved.reduce((sum, item) => sum + (rowHeights[item] ?? 0), 0);
      if (TABLE_MARGIN.top + headHeight + movedHeight <= limit) break;
    }
    const movedHeight = moved.reduce((sum, item) => sum + (rowHeights[item] ?? 0), 0);
    if (
      moved.length > 0 &&
      remaining.length > 0 &&
      TABLE_MARGIN.top + headHeight + movedHeight <= limit
    ) {
      pages[lastIndex] = remaining;
      pages.push(moved);
      split = true;
    }
  }

  if (!split) {
    autoTable(doc, { ...build(body), startY, margin: TABLE_MARGIN });
    return;
  }

  pages.forEach((rowIndexes, pageIndex) => {
    if (pageIndex > 0) doc.addPage();
    autoTable(doc, {
      ...build(rowIndexes.map((index) => body[index] ?? [])),
      startY: pageIndex === 0 ? startY : TABLE_MARGIN.top,
      margin: TABLE_MARGIN,
    });
  });
}

function drawFooters(doc: JsPdf, school: string): void {
  const pageCount = doc.getNumberOfPages();
  const width = doc.internal.pageSize.getWidth();
  const height = doc.internal.pageSize.getHeight();
  for (let page = 1; page <= pageCount; page += 1) {
    doc.setPage(page);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(8);
    doc.setTextColor(100, 116, 139);
    doc.text(school, PAGE_MARGIN, height - 7);
    doc.text(`Halaman ${page} dari ${pageCount}`, width - PAGE_MARGIN, height - 7, {
      align: "right",
    });
  }
  doc.setTextColor(0, 0, 0);
}

function lastTableY(doc: JsPdf, fallback: number): number {
  const withTable = doc as unknown as { lastAutoTable?: { finalY?: number } };
  return withTable.lastAutoTable?.finalY ?? fallback;
}

export type DailyPdfOptions = {
  date: string;
  formattedDate: string;
  className: string;
  schoolName: string;
  themeColor?: string;
  schoolLogo?: string | null;
  isNonSchoolDay: boolean;
  rows: DailyReportRow[];
  signature?: ReportSignature;
};

export async function exportDailyPdf(options: DailyPdfOptions): Promise<void> {
  const [{ jsPDF: JsPDF }, { default: autoTable }] = await Promise.all([
    import("jspdf"),
    import("jspdf-autotable"),
  ]);
  const doc = new JsPDF({ orientation: "landscape", unit: "mm", format: "a4" });
  const accent = normalizeHex(options.themeColor) ?? "#0F766E";
  const accentRgb = hexToRgb(accent);
  const onAccent = hexToRgb(readableOn(accent));

  const startY = drawHeader(doc, {
    title: "LAPORAN PRESENSI HARIAN",
    school: options.schoolName,
    logo: options.schoolLogo ?? null,
    accent,
    meta: [`Kelas: ${options.className}`, `Tanggal: ${options.formattedDate}`],
    ...(options.isNonSchoolDay
      ? { note: "Status: hari libur / tanpa belajar pada kalender sekolah" }
      : {}),
  });

  const tableBody: TableRow = options.rows.map((row, index) => [
    index + 1,
    row.nis,
    row.student_name,
    row.class_name,
    row.status ? statusLabels[row.status] : "Belum dicatat",
    row.check_in ?? "-",
    row.check_out ?? "-",
    row.notes ?? "",
  ]);
  const buildTable: TableBuilder = (body) => ({
    head: [["No", "NIS", "Nama", "Kelas", "Status", "Masuk", "Keluar", "Catatan"]],
    body,
    theme: "grid",
    styles: {
      font: "helvetica",
      fontSize: 8,
      cellPadding: 1.8,
      overflow: "linebreak",
      textColor: [30, 41, 59],
      lineColor: [203, 213, 225],
      lineWidth: 0.15,
    },
    headStyles: {
      fillColor: accentRgb,
      textColor: onAccent,
      fontStyle: "bold",
      fontSize: 8,
      halign: "center",
    },
    columnStyles: {
      0: { cellWidth: 10, halign: "center" },
      1: { cellWidth: 22, halign: "center" },
      2: { cellWidth: 58, halign: "left" },
      3: { cellWidth: 28, halign: "center" },
      4: { cellWidth: 28, halign: "center" },
      5: { cellWidth: 18, halign: "center" },
      6: { cellWidth: 18, halign: "center" },
      7: { halign: "center" },
    },
    didParseCell: (data) => {
      if (!options.isNonSchoolDay) return;
      if (data.section === "body" && data.column.index === 4) {
        data.cell.styles.fillColor = [254, 226, 226];
        data.cell.styles.textColor = [153, 27, 27];
        data.cell.styles.fontStyle = "bold";
      }
    },
  });
  const legendItems: LegendItem[] = [
    ...STATUS_ORDER.map((status) => ({
      text: `${statusShort[status]} = ${statusLabels[status]}`,
    })),
    { text: "Belum dicatat = belum ada catatan" },
    ...(options.isNonSchoolDay
      ? [{ text: "Libur = hari libur sekolah", danger: true }]
      : []),
  ];
  const signatureReserve = options.signature
    ? 6 + measureLegendHeight(doc, legendItems) + 10 + signatureBlockHeight(doc, options.signature) + 2
    : 0;
  drawTable(
    doc,
    autoTable,
    () => new JsPDF({ unit: "mm", format: [297, 2000] }),
    startY,
    tableBody,
    buildTable,
    signatureReserve,
  );

  const dailyLegendY = drawLegend(doc, Math.min(lastTableY(doc, startY) + 6, 196), legendItems);
  if (options.signature) {
    drawSignatures(doc, options.signature, dailyLegendY + 10);
  }

  drawFooters(doc, options.schoolName);
  doc.save(`presensi-harian-${options.date}.pdf`);
}

export type MonthlyPdfOptions = {
  month: string;
  formattedMonth: string;
  className: string;
  schoolName: string;
  themeColor?: string;
  schoolLogo?: string | null;
  days: number;
  dayTypes: Record<string, string>;
  rows: MonthlyReportRow[];
  effectiveDays: number;
  signature?: ReportSignature;
};

type DayKind = "holiday" | "weekend" | "school";

export async function exportMonthlyPdf(options: MonthlyPdfOptions): Promise<void> {
  const [{ jsPDF: JsPDF }, { default: autoTable }] = await Promise.all([
    import("jspdf"),
    import("jspdf-autotable"),
  ]);
  const doc = new JsPDF({ orientation: "landscape", unit: "mm", format: "a4" });
  const accent = normalizeHex(options.themeColor) ?? "#0F766E";
  const accentRgb = hexToRgb(accent);
  const onAccent = hexToRgb(readableOn(accent));

  const dayList = Array.from({ length: options.days }, (_, index) => index + 1);
  const kinds = new Map<number, DayKind>();
  for (const day of dayList) {
    const date = dayDate(options.month, day);
    const type = options.dayTypes[date];
    const holiday = type === "holiday" || type === "no_school";
    kinds.set(day, holiday ? "holiday" : isWeekend(date) ? "weekend" : "school");
  }

  const chunks = [dayList.filter((day) => day <= 16), dayList.filter((day) => day > 16)].filter(
    (chunk) => chunk.length > 0,
  );
  const summaryHead = [
    ...STATUS_ORDER.map((status) => statusShort[status]),
    "Total",
    "% Hadir",
  ];

  chunks.forEach((chunk, chunkIndex) => {
    if (chunkIndex > 0) doc.addPage();
    const isLast = chunkIndex === chunks.length - 1;
    const startY = drawHeader(doc, {
      title: "LAPORAN PRESENSI BULANAN",
      school: options.schoolName,
      logo: options.schoolLogo ?? null,
      accent,
      meta: [
        `Kelas: ${options.className}`,
        `Bulan: ${options.formattedMonth}`,
        `Hari efektif: ${options.effectiveDays} dari ${options.days} hari`,
        `Bagian ${chunkIndex + 1} dari ${chunks.length}${isLast ? " (dengan rekap)" : ""}`,
      ],
    });

    const firstDayColumn = 4;
    const head = [
      "No",
      "NIS",
      "Nama",
      "Kelas",
      ...chunk.map((day) => String(day)),
      ...(isLast ? summaryHead : []),
    ];

    const body = options.rows.map((row, index) => {
      const dayValues = chunk.map((day) => {
        const status = row.statuses[String(day)];
        if (status) return statusShort[status];
        const kind = kinds.get(day);
        return kind === "holiday" || kind === "weekend" ? "L" : "-";
      });
      return [
        index + 1,
        row.nis,
        row.student_name,
        row.class_name,
        ...dayValues,
        ...(isLast
          ? [
              ...STATUS_ORDER.map((status) => row[status]),
              row.recorded,
              formatRate(row.attendance_rate),
            ]
          : []),
      ];
    });

    const contentWidth = doc.internal.pageSize.getWidth() - PAGE_MARGIN * 2;
    const identityWidth = 9 + 18 + 52 + 22;
    const summaryWidths = [7, 7, 7, 7, 7, 7, 9.5, 13.5];
    const summaryWidth = isLast
      ? summaryWidths.reduce((total, width) => total + width, 0)
      : 0;
    const dayWidth = (contentWidth - identityWidth - summaryWidth) / chunk.length;

    const columnStyles: Record<number, Record<string, unknown>> = {
      0: { cellWidth: 9, halign: "center" },
      1: { cellWidth: 18, halign: "center" },
      2: { cellWidth: 52, halign: "left" },
      3: { cellWidth: 22, halign: "center" },
    };
    chunk.forEach((_, index) => {
      columnStyles[firstDayColumn + index] = {
        cellWidth: dayWidth,
        halign: "center",
      };
    });
    if (isLast) {
      summaryHead.forEach((_, index) => {
        columnStyles[firstDayColumn + chunk.length + index] = {
          cellWidth: summaryWidths[index] ?? 7,
          halign: "center",
        };
      });
    }

    const buildTable: TableBuilder = (tableRows) => ({
      head: [head],
      body: tableRows,
      theme: "grid",
      styles: {
        font: "helvetica",
        fontSize: 7.5,
        cellPadding: 1.4,
        overflow: "linebreak",
        textColor: [30, 41, 59],
        lineColor: [203, 213, 225],
        lineWidth: 0.12,
      },
      headStyles: {
        fillColor: accentRgb,
        textColor: onAccent,
        fontStyle: "bold",
        fontSize: 7,
        halign: "center",
      },
      columnStyles,
      didParseCell: (data) => {
        const column = data.column.index;
        if (column < firstDayColumn || column >= firstDayColumn + chunk.length) return;
        const day = chunk[column - firstDayColumn];
        if (day === undefined) return;
        const kind = kinds.get(day);
        if (kind === "holiday") {
          data.cell.styles.fillColor = [254, 226, 226];
          data.cell.styles.textColor = [153, 27, 27];
          data.cell.styles.fontStyle = "bold";
        } else if (kind === "weekend") {
          data.cell.styles.fillColor = [241, 245, 249];
          data.cell.styles.textColor = [100, 116, 139];
        }
      },
    });
    const legendItems: LegendItem[] = [
      ...STATUS_ORDER.map((status) => ({
        text: `${statusShort[status]} = ${statusLabels[status]}`,
      })),
      { text: "L = libur (merah: libur sekolah, abu-abu: akhir pekan)", danger: true },
    ];
    const signatureReserve =
      isLast && options.signature
        ? 6 +
          measureLegendHeight(doc, legendItems) +
          10 +
          signatureBlockHeight(doc, options.signature) +
          2
        : 0;
    drawTable(
      doc,
      autoTable,
      () => new JsPDF({ unit: "mm", format: [297, 2000] }),
      startY,
      body,
      buildTable,
      signatureReserve,
    );

    const legendY = drawLegend(doc, Math.min(lastTableY(doc, startY) + 6, 196), legendItems);
    if (isLast && options.signature) {
      drawSignatures(doc, options.signature, legendY + 10);
    }
  });

  drawFooters(doc, options.schoolName);
  doc.save(`presensi-bulanan-${options.month}.pdf`);
}

export type RangeClassSummary = {
  class_name: string;
  counts: Record<string, number>;
  total: number;
  present: number;
  rate: number;
};

export type RangePdfOptions = {
  startDate: string;
  endDate: string;
  formattedRange: string;
  className: string;
  schoolName: string;
  themeColor?: string;
  schoolLogo?: string | null;
  formula: string;
  totalRecords: number;
  attendanceRate: number;
  classRows: RangeClassSummary[];
  rows: RecapRow[];
  signature?: ReportSignature;
};

export async function exportRangePdf(options: RangePdfOptions): Promise<void> {
  const [{ jsPDF: JsPDF }, { default: autoTable }] = await Promise.all([
    import("jspdf"),
    import("jspdf-autotable"),
  ]);
  const doc = new JsPDF({ orientation: "landscape", unit: "mm", format: "a4" });
  const accent = normalizeHex(options.themeColor) ?? "#0F766E";
  const accentRgb = hexToRgb(accent);
  const onAccent = hexToRgb(readableOn(accent));
  const formulaLabel =
    options.formula === "hadir_plus_terlambat" ? "Hadir + terlambat" : "Hadir saja";

  const startY = drawHeader(doc, {
    title: "REKAP KEHADIRAN RENTANG TANGGAL",
    school: options.schoolName,
    logo: options.schoolLogo ?? null,
    accent,
    meta: [
      `Rentang: ${options.formattedRange}`,
      `Kelas: ${options.className}`,
      `Total catatan: ${options.totalRecords}`,
      `Tingkat kehadiran: ${formatRate(options.attendanceRate)} (${formulaLabel})`,
    ],
  });

  const statusColumns = STATUS_ORDER.map((status) => statusLabels[status]);
  let nextY = startY;

  if (options.classRows.length > 0) {
    autoTable(doc, {
      startY: nextY,
      margin: { left: PAGE_MARGIN, right: PAGE_MARGIN },
      head: [["Kelas", ...statusColumns, "Total", "Kehadiran"]],
      body: options.classRows.map((row) => [
        row.class_name,
        ...STATUS_ORDER.map((status) => row.counts[status] ?? 0),
        row.total,
        row.total > 0 ? formatRate(row.rate) : "-",
      ]),
      theme: "grid",
      styles: {
        font: "helvetica",
        fontSize: 7.5,
        cellPadding: 1.5,
        textColor: [30, 41, 59],
        lineColor: [203, 213, 225],
        lineWidth: 0.12,
      },
      headStyles: {
        fillColor: accentRgb,
        textColor: onAccent,
        fontStyle: "bold",
        fontSize: 7.5,
        halign: "center",
      },
      columnStyles: {
        0: { cellWidth: 45, halign: "left" },
      },
    });
    nextY = lastTableY(doc, nextY) + 8;
  }

  if (nextY > doc.internal.pageSize.getHeight() - 45) {
    doc.addPage();
    nextY = drawHeader(doc, {
      title: "REKAP KEHADIRAN RENTANG TANGGAL",
      school: options.schoolName,
      logo: options.schoolLogo ?? null,
      accent,
      meta: [
        `Rentang: ${options.formattedRange}`,
        `Kelas: ${options.className}`,
        `Lanjutan rekap per siswa`,
      ],
    });
  }

  const contentWidth = doc.internal.pageSize.getWidth() - PAGE_MARGIN * 2;
  const fixedWidth = 9 + 19 + 52 + 24;
  const trailingCount = statusColumns.length + 2;
  const trailingWidth = Math.max(10, (contentWidth - fixedWidth) / trailingCount);
  const mainColumnStyles: Record<number, Record<string, unknown>> = {
    0: { cellWidth: 9, halign: "center" },
    1: { cellWidth: 19, halign: "center" },
    2: { cellWidth: 52, halign: "left" },
    3: { cellWidth: 24, halign: "center" },
  };
  for (let index = 0; index < trailingCount; index += 1) {
    mainColumnStyles[4 + index] = { cellWidth: trailingWidth, halign: "center" };
  }
  const tableBody: TableRow = options.rows.map((row, index) => [
    index + 1,
    row.nis,
    row.student_name,
    row.class_name,
    ...STATUS_ORDER.map((status) => row[status]),
    row.total,
    formatRate(row.attendance_rate),
  ]);
  const buildTable: TableBuilder = (body) => ({
    head: [[
      "No",
      "NIS",
      "Nama",
      "Kelas",
      ...statusColumns,
      "Total",
      "Kehadiran",
    ]],
    body,
    theme: "grid",
    styles: {
      font: "helvetica",
      fontSize: 7.5,
      cellPadding: 1.3,
      overflow: "linebreak",
      textColor: [30, 41, 59],
      lineColor: [203, 213, 225],
      lineWidth: 0.12,
    },
    headStyles: {
      fillColor: accentRgb,
      textColor: onAccent,
      fontStyle: "bold",
      fontSize: 7,
      halign: "center",
    },
    columnStyles: mainColumnStyles,
  });
  const signatureReserve = options.signature
    ? 10 + signatureBlockHeight(doc, options.signature) + 2
    : 0;
  drawTable(
    doc,
    autoTable,
    () => new JsPDF({ unit: "mm", format: [297, 2000] }),
    nextY,
    tableBody,
    buildTable,
    signatureReserve,
  );

  if (options.signature) {
    drawSignatures(doc, options.signature, lastTableY(doc, nextY) + 10);
  }

  drawFooters(doc, options.schoolName);
  doc.save(`rekap-presensi-${options.startDate}-${options.endDate}.pdf`);
}
