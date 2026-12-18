import { useEffect, useMemo, useState } from "react";
import { CalendarRange, FileSpreadsheet, FileText, Search } from "lucide-react";
import {
  fetchMonthlyReport,
  useMonthlyReport,
  type ReportClass,
} from "./queries";
import { downloadXls } from "./export";
import { exportMonthlyPdf } from "./pdf";
import type { XlsColumnTint } from "./export";
import { useSchoolBranding } from "../../app/branding-provider";
import { loadPngImage } from "../../lib/image";
import {
  STATUS_ORDER,
  dayDate,
  formatMonth,
  formatRate,
  formatReportDate,
  isWeekend,
  jakartaMonth,
  jakartaToday,
  statusLabels,
  statusShort,
  weekdayShort,
} from "./status";
import type { ReportSignature } from "./signature";

const PAGE_SIZE = 50;

type Props = {
  classes: ReportClass[];
  formula: string;
  signature: ReportSignature;
};

function daysInMonth(monthValue: string): number {
  const [year, month] = monthValue.split("-").map(Number);
  return new Date(Date.UTC(year ?? 2000, month ?? 1, 0)).getUTCDate();
}

export function MonthlyReport({ classes, formula, signature }: Props) {
  const { branding } = useSchoolBranding();
  const [month, setMonth] = useState(jakartaMonth);
  const [classId, setClassId] = useState("");
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [page, setPage] = useState(1);
  const [isExporting, setIsExporting] = useState(false);
  const [isExportingPdf, setIsExportingPdf] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);

  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedSearch(search.trim()), 300);
    return () => window.clearTimeout(timer);
  }, [search]);

  useEffect(() => {
    setPage(1);
  }, [month, classId, debouncedSearch]);

  const reportQuery = useMonthlyReport(
    { month, classId, search: debouncedSearch },
    Boolean(month),
  );

  const rows = reportQuery.data?.rows ?? [];
  const days = reportQuery.data?.days ?? daysInMonth(month);
  const dayTypes = reportQuery.data?.day_types ?? {};
  const totalPages = Math.max(1, Math.ceil(rows.length / PAGE_SIZE));
  const currentPage = Math.min(page, totalPages);
  const pagedRows = rows.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE);
  const dayList = useMemo(
    () => Array.from({ length: days }, (_, index) => index + 1),
    [days],
  );

  const effectiveDays = useMemo(
    () =>
      dayList.filter((day) => {
        const date = dayDate(month, day);
        const type = dayTypes[date];
        return !isWeekend(date) && type !== "holiday" && type !== "no_school";
      }).length,
    [dayList, dayTypes, month],
  );

  const dayKinds = useMemo(() => {
    const map = new Map<number, "holiday" | "weekend" | "school">();
    for (const day of dayList) {
      const date = dayDate(month, day);
      const type = dayTypes[date];
      map.set(
        day,
        type === "holiday" || type === "no_school"
          ? "holiday"
          : isWeekend(date)
            ? "weekend"
            : "school",
      );
    }
    return map;
  }, [dayList, dayTypes, month]);

  const columnTints = useMemo(() => {
    const tints: Record<number, XlsColumnTint> = {};
    for (const day of dayList) {
      if (dayKinds.get(day) === "weekend") {
        tints[day + 3] = { fill: "F1F5F9", color: "64748B" };
      }
    }
    for (const day of dayList) {
      if (dayKinds.get(day) === "holiday") {
        tints[day + 3] = { fill: "FEE2E2", color: "991B1B", bold: true };
      }
    }
    return tints;
  }, [dayList, dayKinds]);

  const totals = useMemo(() => {
    const base: Record<(typeof STATUS_ORDER)[number], number> = {
      hadir: 0,
      terlambat: 0,
      izin: 0,
      sakit: 0,
      alpa: 0,
      bolos: 0,
    };
    let recorded = 0;
    for (const row of rows) {
      for (const status of STATUS_ORDER) base[status] += row[status];
      recorded += row.recorded;
    }
    const present =
      base.hadir +
      (formula === "hadir_plus_terlambat" ? base.terlambat : 0);
    return {
      ...base,
      recorded,
      rate: recorded > 0 ? (present / recorded) * 100 : 0,
    };
  }, [rows, formula]);

  const handleExport = async () => {
    setExportError(null);
    setIsExporting(true);
    try {
      const data = await fetchMonthlyReport({
        month,
        classId,
        search: debouncedSearch,
        limit: 1000,
      });
      if (data.rows.length === 0) {
        setExportError("Tidak ada data siswa untuk diekspor pada filter ini.");
        return;
      }
      const className = classes.find((item) => item.id === classId)?.name ?? "Semua kelas";
      const header: Array<string | number> = [
        "No",
        "NIS",
        "Nama",
        "Kelas",
        ...dayList.map((day) => day),
        ...STATUS_ORDER.map((status) => statusShort[status]),
        "Total",
        "% Hadir",
      ];
      const logo = branding.logo_url ? await loadPngImage(branding.logo_url) : null;
      await downloadXls({
        fileName: `presensi-bulanan-${month}.xlsx`,
        sheetName: "Bulanan",
        title: "LAPORAN PRESENSI BULANAN",
        schoolName: branding.school_name,
        themeColor: branding.theme_color,
        schoolLogo: logo,
        meta: [
          `Kelas: ${className}`,
          `Bulan: ${formatMonth(month)}`,
          `Hari efektif: ${effectiveDays} dari ${days} hari`,
        ],
        legend: [
          ...STATUS_ORDER.map((status) => `${statusShort[status]} = ${statusLabels[status]}`),
          {
            text: "L = libur (merah: libur sekolah, abu-abu: akhir pekan)",
            color: "B91C1C",
          },
        ],
        header,
        widths: [
          5, 14, 28, 14,
          ...dayList.map(() => 4),
          ...STATUS_ORDER.map(() => 5),
          7, 9,
        ],
        leftColumns: [2],
        columnTints,
        tintHeader: true,
        signature: { ...signature, date: formatReportDate(jakartaToday()) },
        print: { fitToWidth: 2, repeatColumns: "$A:$D" },
        rows: data.rows.map((row, index) => [
          index + 1,
          row.nis,
          row.student_name,
          row.class_name,
          ...dayList.map((day) => {
            const status = row.statuses[String(day)];
            if (status) return statusShort[status];
            const kind = dayKinds.get(day);
            return kind === "holiday" || kind === "weekend" ? "L" : "-";
          }),
          ...STATUS_ORDER.map((status) => row[status]),
          row.recorded,
          formatRate(row.attendance_rate),
        ]),
      });
    } catch (error) {
      setExportError(error instanceof Error ? error.message : "Ekspor Excel gagal.");
    } finally {
      setIsExporting(false);
    }
  };

  const handleExportPdf = async () => {
    setExportError(null);
    setIsExportingPdf(true);
    try {
      const data = await fetchMonthlyReport({
        month,
        classId,
        search: debouncedSearch,
        limit: 1000,
      });
      if (data.rows.length === 0) {
        setExportError("Tidak ada data siswa untuk diekspor pada filter ini.");
        return;
      }
      const className = classes.find((item) => item.id === classId)?.name ?? "Semua kelas";
      const logo = branding.logo_url ? await loadPngImage(branding.logo_url) : null;
      await exportMonthlyPdf({
        month,
        formattedMonth: formatMonth(month),
        className,
        schoolName: branding.school_name,
        themeColor: branding.theme_color,
        schoolLogo: logo?.dataUrl ?? null,
        days: data.days,
        dayTypes: data.day_types,
        rows: data.rows,
        effectiveDays,
        signature: { ...signature, date: formatReportDate(jakartaToday()) },
      });
    } catch (error) {
      setExportError(error instanceof Error ? error.message : "Ekspor PDF gagal.");
    } finally {
      setIsExportingPdf(false);
    }
  };

  return (
    <>
      <div className="panel report-filter-panel">
        <div className="report-filters report-filters-monthly">
          <div className="form-field">
            <label className="field-label" htmlFor="monthly-month">Bulan</label>
            <input
              id="monthly-month"
              type="month"
              value={month}
              onChange={(event) => setMonth(event.target.value)}
            />
          </div>
          <div className="form-field">
            <label className="field-label" htmlFor="monthly-class">Kelas</label>
            <select
              id="monthly-class"
              value={classId}
              onChange={(event) => setClassId(event.target.value)}
            >
              <option value="">Semua kelas</option>
              {classes.map((item) => (
                <option key={item.id} value={item.id}>{item.name}</option>
              ))}
            </select>
          </div>
          <div className="form-field">
            <label className="field-label" htmlFor="monthly-search">Cari siswa</label>
            <label className="search-input report-search">
              <Search size={15} aria-hidden="true" />
              <input
                id="monthly-search"
                type="search"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Nama atau NIS"
              />
            </label>
          </div>
          <div className="form-field report-export-field">
            <span className="field-label">Unduhan</span>
            <div className="report-export-actions">
              <button
                type="button"
                className="button-outline"
                onClick={() => void handleExport()}
                disabled={isExporting || isExportingPdf || reportQuery.isLoading || rows.length === 0}
              >
                <FileSpreadsheet size={16} aria-hidden="true" />
                {isExporting ? "Menyiapkan..." : "Ekspor .xlsx"}
              </button>
              <button
                type="button"
                className="button-outline"
                onClick={() => void handleExportPdf()}
                disabled={isExporting || isExportingPdf || reportQuery.isLoading || rows.length === 0}
              >
                <FileText size={16} aria-hidden="true" />
                {isExportingPdf ? "Menyiapkan..." : "Ekspor PDF"}
              </button>
            </div>
          </div>
        </div>
        <div className="report-presets">
          <button type="button" className="button-quiet button-compact" onClick={() => setMonth(jakartaMonth())}>
            Bulan ini
          </button>
          <span className="report-range-note">
            <CalendarRange size={15} aria-hidden="true" /> {formatMonth(month)} · {days} hari · {effectiveDays} hari efektif
          </span>
        </div>
      </div>

      {exportError ? <p className="alert-error" role="alert">{exportError}</p> : null}

      {reportQuery.isError ? (
        <div className="panel inline-error" role="alert">
          <p>Laporan bulanan gagal dimuat.</p>
          <button type="button" className="button-quiet" onClick={() => void reportQuery.refetch()}>
            Coba lagi
          </button>
        </div>
      ) : (
        <>
          <div className="report-kpis">
            <article className="report-kpi report-kpi-primary">
              <span>Tingkat kehadiran</span>
              <strong>{formatRate(totals.rate)}</strong>
              <small>{formula === "hadir_plus_terlambat" ? "Hadir + terlambat" : "Hadir saja"}</small>
            </article>
            <article className="report-kpi">
              <span>Total siswa</span>
              <strong>{rows.length}</strong>
              <small>{totals.recorded} catatan kehadiran</small>
            </article>
            {STATUS_ORDER.map((status) => (
              <article key={status} className={`report-kpi report-kpi-${status}`}>
                <span>{statusLabels[status]}</span>
                <strong>{totals[status] ?? 0}</strong>
                <small>
                  {totals.recorded > 0
                    ? formatRate(((totals[status] ?? 0) / totals.recorded) * 100)
                    : "-"}
                </small>
              </article>
            ))}
          </div>

          <div className="panel">
            <div className="panel-head">
              <div>
                <h2>Matriks kehadiran {formatMonth(month)}</h2>
                <p className="muted">
                  Kolom tanggal menyesuaikan jumlah hari pada bulan ({days} hari). Kolom merah menandai hari libur sekolah, kolom abu-abu menandai akhir pekan.
                </p>
              </div>
            </div>

            <div className="matrix-legend">
              {STATUS_ORDER.map((status) => (
                <span key={status}>
                  <b className={`matrix-dot att-cell-${status}`}>{statusShort[status]}</b>
                  {statusLabels[status]}
                </span>
              ))}
              <span>
                <b className="matrix-dot att-cell-empty">-</b>
                Belum dicatat
              </span>
              <span>
                <b className="matrix-dot att-cell-libur">L</b>
                Libur
              </span>
            </div>

            {reportQuery.isLoading ? (
              <p className="loading-block">Memuat laporan bulanan...</p>
            ) : rows.length === 0 ? (
              <div className="empty-panel empty-panel-compact">
                <CalendarRange size={24} aria-hidden="true" />
                <h3>Belum ada siswa</h3>
                <p className="muted">Tidak ada siswa aktif pada kelas dan bulan ini.</p>
              </div>
            ) : (
              <div className="matrix-wrap">
                <table className="matrix-table">
                  <thead>
                    <tr>
                      <th scope="col" className="matrix-sticky">Siswa</th>
                      <th scope="col">Kelas</th>
                      {dayList.map((day) => {
                        const date = dayDate(month, day);
                        const type = dayTypes[date];
                        const holiday = type === "holiday" || type === "no_school";
                        const off = holiday || isWeekend(date);
                        return (
                          <th
                            key={day}
                            scope="col"
                            className={off ? `matrix-day ${holiday ? "matrix-day-libur" : "matrix-day-off"}` : "matrix-day"}
                            title={`${weekdayShort(date)} ${date}${type ? ` · ${type}` : ""}`}
                          >
                            <span>{day}</span>
                            <small>{weekdayShort(date)}</small>
                          </th>
                        );
                      })}
                      {STATUS_ORDER.map((status) => (
                        <th key={status} scope="col" className="matrix-total-col" title={statusLabels[status]}>
                          {statusShort[status]}
                        </th>
                      ))}
                      <th scope="col" className="matrix-total-col">Total</th>
                      <th scope="col" className="matrix-total-col">%</th>
                    </tr>
                  </thead>
                  <tbody>
                    {pagedRows.map((row) => (
                      <tr key={row.student_id}>
                        <th scope="row" className="matrix-sticky">
                          <span className="report-student">{row.student_name}</span>
                          <span className="report-nis">NIS {row.nis}</span>
                        </th>
                        <td>{row.class_name}</td>
                        {dayList.map((day) => {
                          const date = dayDate(month, day);
                          const type = dayTypes[date];
                          const holiday = type === "holiday" || type === "no_school";
                          const off = holiday || isWeekend(date);
                          const status = row.statuses[String(day)];
                          const offClass = holiday ? "matrix-day-libur" : "matrix-day-off";
                          return (
                            <td
                              key={day}
                              className={`matrix-day ${off ? offClass : ""} att-cell-${status ?? "empty"}`}
                              title={status ? `${day} ${formatMonth(month)}: ${statusLabels[status]}` : `${day} ${formatMonth(month)}: belum dicatat`}
                            >
                              {status ? statusShort[status] : "-"}
                            </td>
                          );
                        })}
                        {STATUS_ORDER.map((status) => (
                          <td key={status} className="matrix-total-col">{row[status]}</td>
                        ))}
                        <td className="matrix-total-col"><strong>{row.recorded}</strong></td>
                        <td className="matrix-total-col">{formatRate(row.attendance_rate)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {rows.length > PAGE_SIZE ? (
              <div className="pagination">
                <span>
                  Menampilkan {(currentPage - 1) * PAGE_SIZE + 1} sampai{" "}
                  {Math.min(currentPage * PAGE_SIZE, rows.length)} dari {rows.length} siswa
                </span>
                <div className="pagination-actions">
                  <button
                    type="button"
                    className="button-quiet button-compact"
                    disabled={currentPage <= 1}
                    onClick={() => setPage(Math.max(1, currentPage - 1))}
                  >
                    Sebelumnya
                  </button>
                  <span>Halaman {currentPage} / {totalPages}</span>
                  <button
                    type="button"
                    className="button-quiet button-compact"
                    disabled={currentPage >= totalPages}
                    onClick={() => setPage(Math.min(totalPages, currentPage + 1))}
                  >
                    Berikutnya
                  </button>
                </div>
              </div>
            ) : null}
          </div>
        </>
      )}
    </>
  );
}

