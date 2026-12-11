import { useEffect, useState } from "react";
import {
  AlertTriangle,
  CalendarDays,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  FileText,
  Search,
} from "lucide-react";
import {
  fetchDailyReport,
  useDailyReport,
  type DailyReportRow,
  type ReportClass,
} from "./queries";
import { ManualAttendanceDialog } from "./manual-attendance-dialog";
import { canManageAttendance } from "./manual-attendance";
import { downloadXls } from "./export";
import type { XlsColumnTint } from "./export";
import { exportDailyPdf } from "./pdf";
import {
  STATUS_ORDER,
  formatLongDate,
  jakartaToday,
  statusLabels,
} from "./status";
import type { AppRole } from "../master-data/queries";

type Props = {
  classes: ReportClass[];
  role: AppRole;
};

const SCHOOL_NAME = "SMK Negeri 7 Pandeglang";

export function DailyReport({ classes, role }: Props) {
  const [date, setDate] = useState(jakartaToday);
  const [classId, setClassId] = useState("");
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [isExporting, setIsExporting] = useState(false);
  const [isExportingPdf, setIsExportingPdf] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);
  const [selectedRow, setSelectedRow] = useState<DailyReportRow | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const canManage = canManageAttendance(role);
  const piketTodayOnly = role === "petugas_piket" && date !== jakartaToday();

  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedSearch(search.trim()), 300);
    return () => window.clearTimeout(timer);
  }, [search]);

  const reportQuery = useDailyReport(
    { date, classId, search: debouncedSearch },
    Boolean(date),
  );

  const rows = reportQuery.data?.rows ?? [];
  const dayType = reportQuery.data?.day_type ?? null;
  const isNonSchoolDay = dayType === "holiday" || dayType === "no_school";

  const counts = STATUS_ORDER.reduce<Record<string, number>>((acc, status) => {
    acc[status] = rows.filter((row) => row.status === status).length;
    return acc;
  }, {});
  const unrecorded = rows.filter((row) => row.status === null).length;

  const dayNote = isNonSchoolDay
    ? `Status: ${dayType === "holiday" ? "hari libur" : "hari tanpa belajar"} di kalender sekolah`
    : null;

  const handleExport = async () => {
    setExportError(null);
    setIsExporting(true);
    try {
      const data = await fetchDailyReport({
        date,
        classId,
        search: debouncedSearch,
        limit: 1000,
      });
      if (data.rows.length === 0) {
        setExportError("Tidak ada data siswa untuk diekspor pada filter ini.");
        return;
      }
      const className = classes.find((item) => item.id === classId)?.name ?? "Semua kelas";
      const columnTints: Record<number, XlsColumnTint> = isNonSchoolDay
        ? { 4: { fill: "FEE2E2", color: "B91C1C", bold: true } }
        : {};
      await downloadXls({
        fileName: `presensi-harian-${date}.xlsx`,
        sheetName: "Harian",
        title: "LAPORAN PRESENSI HARIAN",
        schoolName: SCHOOL_NAME,
        meta: [
          `Kelas: ${className}`,
          `Tanggal: ${formatLongDate(date)}`,
          ...(dayNote ? [dayNote] : []),
        ],
        legend: [
          ...STATUS_ORDER.map((status) => statusLabels[status]),
          "Belum dicatat",
          ...(isNonSchoolDay
            ? [{ text: "Libur - hari libur sekolah (kolom status merah)", color: "B91C1C" }]
            : []),
        ],
        header: ["No", "NIS", "Nama", "Kelas", "Status", "Masuk", "Keluar", "Catatan"],
        widths: [5, 14, 28, 14, 14, 10, 10, 26],
        leftColumns: [2],
        columnTints,
        print: { fitToWidth: 1 },
        rows: data.rows.map((row, index) => [
          index + 1,
          row.nis,
          row.student_name,
          row.class_name,
          row.status ? statusLabels[row.status] : "Belum dicatat",
          row.check_in ?? "-",
          row.check_out ?? "-",
          row.notes ?? "",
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
      const data = await fetchDailyReport({
        date,
        classId,
        search: debouncedSearch,
        limit: 1000,
      });
      if (data.rows.length === 0) {
        setExportError("Tidak ada data siswa untuk diekspor pada filter ini.");
        return;
      }
      const className = classes.find((item) => item.id === classId)?.name ?? "Semua kelas";
      await exportDailyPdf({
        date,
        formattedDate: formatLongDate(date),
        className,
        schoolName: SCHOOL_NAME,
        isNonSchoolDay,
        rows: data.rows,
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
        <div className="report-filters report-filters-daily">
          <div className="form-field">
            <label className="field-label" htmlFor="daily-date">Tanggal</label>
            <input
              id="daily-date"
              type="date"
              value={date}
              onChange={(event) => setDate(event.target.value)}
            />
          </div>
          <div className="form-field">
            <label className="field-label" htmlFor="daily-class">Kelas</label>
            <select
              id="daily-class"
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
            <label className="field-label" htmlFor="daily-search">Cari siswa</label>
            <label className="search-input report-search">
              <Search size={15} aria-hidden="true" />
              <input
                id="daily-search"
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
          <button type="button" className="button-quiet button-compact" onClick={() => setDate(jakartaToday())}>
            Hari ini
          </button>
          <span className="report-range-note">
            <CalendarDays size={15} aria-hidden="true" /> {formatLongDate(date)}
            {isNonSchoolDay ? " · ditandai libur" : ""}
          </span>
        </div>
      </div>

      {isNonSchoolDay ? (
        <p className="alert-warning" role="status">
          <AlertTriangle size={16} aria-hidden="true" />
          Tanggal ini tercatat sebagai {dayType === "holiday" ? "hari libur" : "hari tanpa belajar"} di kalender sekolah.
        </p>
      ) : null}

      {exportError ? <p className="alert-error" role="alert">{exportError}</p> : null}
      {notice ? (
        <p className="alert-success" role="status">
          <CheckCircle2 size={16} aria-hidden="true" /> {notice}
        </p>
      ) : null}

      {reportQuery.isError ? (
        <div className="panel inline-error" role="alert">
          <p>Laporan harian gagal dimuat.</p>
          <button type="button" className="button-quiet" onClick={() => void reportQuery.refetch()}>
            Coba lagi
          </button>
        </div>
      ) : (
        <>
          <div className="report-kpis report-kpis-daily">
            <article className="report-kpi report-kpi-primary">
              <span>Total siswa</span>
              <strong>{rows.length}</strong>
              <small>{unrecorded} belum dicatat</small>
            </article>
            {STATUS_ORDER.map((status) => (
              <article key={status} className={`report-kpi report-kpi-${status}`}>
                <span>{statusLabels[status]}</span>
                <strong>{counts[status] ?? 0}</strong>
                <small>{rows.length > 0 ? `${Math.round(((counts[status] ?? 0) / rows.length) * 100)}%` : "-"}</small>
              </article>
            ))}
            <article className="report-kpi report-kpi-belum">
              <span>Belum dicatat</span>
              <strong>{unrecorded}</strong>
              <small>perlu scan atau input manual</small>
            </article>
          </div>

          <div className="panel">
            <div className="panel-head">
              <div>
                <h2>Daftar kehadiran</h2>
                <p className="muted">
                  {rows.length} siswa pada {formatLongDate(date)}.
                </p>
              </div>
              <div className="report-export-actions">
                <button
                  type="button"
                  className="button-quiet button-compact"
                  onClick={() => void handleExport()}
                  disabled={isExporting || isExportingPdf || rows.length === 0}
                >
                  <Download size={14} aria-hidden="true" /> .xlsx
                </button>
                <button
                  type="button"
                  className="button-quiet button-compact"
                  onClick={() => void handleExportPdf()}
                  disabled={isExporting || isExportingPdf || rows.length === 0}
                >
                  <Download size={14} aria-hidden="true" /> PDF
                </button>
              </div>
            </div>

            {reportQuery.isLoading ? (
              <p className="loading-block">Memuat laporan harian...</p>
            ) : rows.length === 0 ? (
              <div className="empty-panel empty-panel-compact">
                <CalendarDays size={24} aria-hidden="true" />
                <h3>Belum ada siswa</h3>
                <p className="muted">Belum ada siswa aktif pada kelas dan tanggal ini.</p>
              </div>
            ) : (
              <div className="table-scroll">
                <table className="report-table daily-table">
                  <thead>
                    <tr>
                      <th scope="col">No</th>
                      <th scope="col">Siswa</th>
                      <th scope="col">Kelas</th>
                      <th scope="col">Status</th>
                      <th scope="col">Masuk</th>
                      <th scope="col">Keluar</th>
                      <th scope="col">Catatan</th>
                      {canManage ? <th scope="col">Aksi</th> : null}
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((row, index) => (
                      <tr key={row.student_id}>
                        <td className="report-index">{index + 1}</td>
                        <th scope="row">
                          <span className="report-student">{row.student_name}</span>
                          <span className="report-nis">NIS {row.nis}</span>
                        </th>
                        <td>{row.class_name}</td>
                        <td>
                          <span className={`att-status att-status-${row.status ?? "belum"}`}>
                            {row.status ? statusLabels[row.status] : "Belum dicatat"}
                          </span>
                        </td>
                        <td>{row.check_in ?? "-"}</td>
                        <td>{row.check_out ?? "-"}</td>
                        <td className="report-notes">{row.notes ?? "-"}</td>
                        {canManage ? (
                          <td>
                            <button
                              type="button"
                              className="button-quiet button-compact"
                              onClick={() => {
                                setNotice(null);
                                setSelectedRow(row);
                              }}
                              disabled={piketTodayOnly}
                              title={
                                piketTodayOnly
                                  ? "Petugas piket hanya dapat mengoreksi hari ini"
                                  : undefined
                              }
                            >
                              {row.status ? "Koreksi" : "Input"}
                            </button>
                          </td>
                        ) : null}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </>
      )}

      <ManualAttendanceDialog
        open={selectedRow !== null}
        row={selectedRow}
        date={date}
        role={role}
        onClose={() => setSelectedRow(null)}
        onSaved={(message) => setNotice(message)}
      />
    </>
  );
}

