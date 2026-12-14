import type { jsPDF } from "jspdf";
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

function drawLegend(doc: JsPdf, startY: number, items: LegendItem[]): void {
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

  autoTable(doc, {
    startY,
    margin: { left: PAGE_MARGIN, right: PAGE_MARGIN },
    head: [["No", "NIS", "Nama", "Kelas", "Status", "Masuk", "Keluar", "Catatan"]],
    body: options.rows.map((row, index) => [
      index + 1,
      row.nis,
      row.student_name,
      row.class_name,
      row.status ? statusLabels[row.status] : "Belum dicatat",
      row.check_in ?? "-",
      row.check_out ?? "-",
      row.notes ?? "",
    ]),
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

  drawLegend(doc, Math.min(lastTableY(doc, startY) + 6, 196), [
    ...STATUS_ORDER.map((status) => ({
      text: `${statusShort[status]} = ${statusLabels[status]}`,
    })),
    { text: "Belum dicatat = belum ada catatan" },
    ...(options.isNonSchoolDay
      ? [{ text: "Libur = hari libur sekolah", danger: true }]
      : []),
  ]);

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

    autoTable(doc, {
      startY,
      margin: { left: PAGE_MARGIN, right: PAGE_MARGIN },
      head: [head],
      body,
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

    drawLegend(doc, Math.min(lastTableY(doc, startY) + 6, 196), [
      ...STATUS_ORDER.map((status) => ({
        text: `${statusShort[status]} = ${statusLabels[status]}`,
      })),
      { text: "L = libur (merah: libur sekolah, abu-abu: akhir pekan)", danger: true },
    ]);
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

  autoTable(doc, {
    startY: nextY,
    margin: { left: PAGE_MARGIN, right: PAGE_MARGIN },
    head: [[
      "No",
      "NIS",
      "Nama",
      "Kelas",
      ...statusColumns,
      "Total",
      "Kehadiran",
    ]],
    body: options.rows.map((row, index) => [
      index + 1,
      row.nis,
      row.student_name,
      row.class_name,
      ...STATUS_ORDER.map((status) => row[status]),
      row.total,
      formatRate(row.attendance_rate),
    ]),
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
    columnStyles: {
      0: { cellWidth: 9, halign: "center" },
      1: { cellWidth: 19, halign: "center" },
      2: { cellWidth: 52, halign: "left" },
      3: { cellWidth: 24, halign: "center" },
    },
  });

  drawFooters(doc, options.schoolName);
  doc.save(`rekap-presensi-${options.startDate}-${options.endDate}.pdf`);
}
