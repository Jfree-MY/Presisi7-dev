import { useEffect, useMemo, useState } from "react";
import { BarChart3, CalendarRange, Download, Search, Users } from "lucide-react";
import { useAttendanceRange, type RecapRow, type ReportClass } from "./queries";
import {
  STATUS_ORDER,
  formatRate,
  jakartaToday,
  shiftDays,
  statusLabels,
} from "./status";

const PAGE_SIZE = 50;

function monthStart(): string {
  return `${jakartaToday().slice(0, 8)}01`;
}

type Props = {
  classes: ReportClass[];
  formula: string;
};

export function RangeReport({ classes, formula }: Props) {
  const [startDate, setStartDate] = useState(monthStart);
  const [endDate, setEndDate] = useState(jakartaToday);
  const [classId, setClassId] = useState("");
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [page, setPage] = useState(1);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedSearch(search.trim());
      setPage(1);
    }, 300);
    return () => window.clearTimeout(timer);
  }, [search]);

  const { rangeValid, summaryQuery, recapQuery } = useAttendanceRange({
    startDate,
    endDate,
    classId,
    search: debouncedSearch,
    page,
    pageSize: PAGE_SIZE,
  });

  const totals = summaryQuery.data?.totals ?? {};
  const totalRecords = useMemo(
    () => STATUS_ORDER.reduce((sum, status) => sum + (totals[status] ?? 0), 0),
    [totals],
  );
  const presentCount = (totals.hadir ?? 0) + (formula === "hadir_plus_terlambat" ? totals.terlambat ?? 0 : 0);
  const attendanceRate = totalRecords > 0 ? (presentCount / totalRecords) * 100 : 0;

  const classRows = useMemo(() => {
    const map = new Map<string, { class_id: string; class_name: string; counts: Record<string, number>; total: number }>();
    for (const row of summaryQuery.data?.rows ?? []) {
      const current = map.get(row.class_id) ?? {
        class_id: row.class_id,
        class_name: row.class_name,
        counts: {},
        total: 0,
      };
      current.counts[row.status] = (current.counts[row.status] ?? 0) + row.total;
      current.total += row.total;
      map.set(row.class_id, current);
    }
    return [...map.values()].sort((left, right) => left.class_name.localeCompare(right.class_name));
  }, [summaryQuery.data?.rows]);

  const recapTotal = recapQuery.data?.total ?? 0;
  const recapRows = recapQuery.data?.rows ?? [];
  const totalPages = Math.max(1, Math.ceil(recapTotal / PAGE_SIZE));

  return (
    <>
      <div className="panel report-filter-panel">
        <div className="report-filters">
          <div className="form-field">
            <label className="field-label" htmlFor="range-start">Dari tanggal</label>
            <input id="range-start" type="date" value={startDate} max={endDate} onChange={(event) => { setStartDate(event.target.value); setPage(1); }} />
          </div>
          <div className="form-field">
            <label className="field-label" htmlFor="range-end">Sampai tanggal</label>
            <input id="range-end" type="date" value={endDate} min={startDate} onChange={(event) => { setEndDate(event.target.value); setPage(1); }} />
          </div>
          <div className="form-field">
            <label className="field-label" htmlFor="range-class">Kelas</label>
            <select id="range-class" value={classId} onChange={(event) => { setClassId(event.target.value); setPage(1); }}>
              <option value="">Semua kelas</option>
              {classes.map((item) => (
                <option key={item.id} value={item.id}>{item.name}</option>
              ))}
            </select>
          </div>
          <div className="form-field">
            <label className="field-label" htmlFor="range-search">Cari siswa</label>
            <label className="search-input report-search">
              <Search size={15} aria-hidden="true" />
              <input
                id="range-search"
                type="search"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Nama atau NIS"
              />
            </label>
          </div>
        </div>
        <div className="report-presets">
          <button type="button" className="button-quiet button-compact" onClick={() => { setStartDate(monthStart()); setEndDate(jakartaToday()); setPage(1); }}>
            Bulan ini
          </button>
          <button type="button" className="button-quiet button-compact" onClick={() => { setEndDate(jakartaToday()); setStartDate(shiftDays(jakartaToday(), -6)); setPage(1); }}>
            7 hari terakhir
          </button>
          <button type="button" className="button-quiet button-compact" onClick={() => { setStartDate(monthStart()); setEndDate(jakartaToday()); setClassId(""); setSearch(""); setPage(1); }}>
            Reset
          </button>
          <span className="report-range-note"><CalendarRange size={15} aria-hidden="true" /> {startDate} s.d. {endDate}</span>
        </div>
      </div>

      {!rangeValid ? (
        <p className="alert-error" role="alert">Tanggal selesai tidak boleh sebelum tanggal mulai.</p>
      ) : summaryQuery.isError || recapQuery.isError ? (
        <div className="panel inline-error" role="alert">
          <p>Laporan gagal dimuat.</p>
          <button type="button" className="button-quiet" onClick={() => { void summaryQuery.refetch(); void recapQuery.refetch(); }}>
            Coba lagi
          </button>
        </div>
      ) : (
        <>
          <div className="report-kpis">
            <article className="report-kpi report-kpi-primary">
              <span>Tingkat kehadiran</span>
              <strong>{formatRate(attendanceRate)}</strong>
              <small>{formula === "hadir_plus_terlambat" ? "Hadir + terlambat" : "Hadir saja"}</small>
            </article>
            <article className="report-kpi">
              <span>Total catatan</span>
              <strong>{totalRecords}</strong>
              <small>{recapTotal} siswa tercatat</small>
            </article>
            {STATUS_ORDER.map((status) => (
              <article key={status} className={`report-kpi report-kpi-${status}`}>
                <span>{statusLabels[status]}</span>
                <strong>{totals[status] ?? 0}</strong>
                <small>{totalRecords > 0 ? formatRate(((totals[status] ?? 0) / totalRecords) * 100) : "0,0%"}</small>
              </article>
            ))}
          </div>

          <div className="panel">
            <div className="panel-head">
              <div>
                <h2>Rekap per kelas</h2>
                <p className="muted">Jumlah catatan kehadiran per status pada rentang tanggal terpilih.</p>
              </div>
              <BarChart3 size={20} aria-hidden="true" />
            </div>

            {summaryQuery.isLoading ? (
              <p className="loading-block">Memuat rekap...</p>
            ) : classRows.length === 0 ? (
              <div className="empty-panel empty-panel-compact">
                <BarChart3 size={24} aria-hidden="true" />
                <h3>Belum ada catatan kehadiran</h3>
                <p className="muted">Catatan akan muncul setelah scan QR, input manual, atau persetujuan izin/sakit.</p>
              </div>
            ) : (
              <div className="table-scroll">
                <table className="report-table">
                  <thead>
                    <tr>
                      <th scope="col">Kelas</th>
                      {STATUS_ORDER.map((status) => <th key={status} scope="col">{statusLabels[status]}</th>)}
                      <th scope="col">Total</th>
                      <th scope="col">Kehadiran</th>
                    </tr>
                  </thead>
                  <tbody>
                    {classRows.map((row) => {
                      const present = (row.counts.hadir ?? 0) + (formula === "hadir_plus_terlambat" ? row.counts.terlambat ?? 0 : 0);
                      return (
                        <tr key={row.class_id}>
                          <th scope="row">{row.class_name}</th>
                          {STATUS_ORDER.map((status) => <td key={status}>{row.counts[status] ?? 0}</td>)}
                          <td><strong>{row.total}</strong></td>
                          <td>{row.total > 0 ? formatRate((present / row.total) * 100) : "-"}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          <div className="panel">
            <div className="panel-head">
              <div>
                <h2>Rekap per siswa</h2>
                <p className="muted">Total {recapTotal} siswa pada rentang dan filter yang sama.</p>
              </div>
              <Users size={20} aria-hidden="true" />
            </div>

            {recapQuery.isLoading ? (
              <p className="loading-block">Memuat rekap siswa...</p>
            ) : recapRows.length === 0 ? (
              <div className="empty-panel empty-panel-compact">
                <Users size={24} aria-hidden="true" />
                <h3>Tidak ada siswa pada filter ini</h3>
                <p className="muted">Coba ubah rentang tanggal, kelas, atau kata kunci pencarian.</p>
              </div>
            ) : (
              <div className="table-scroll">
                <table className="report-table">
                  <thead>
                    <tr>
                      <th scope="col">Siswa</th>
                      <th scope="col">Kelas</th>
                      {STATUS_ORDER.map((status) => <th key={status} scope="col">{statusLabels[status]}</th>)}
                      <th scope="col">Total</th>
                      <th scope="col">Kehadiran</th>
                    </tr>
                  </thead>
                  <tbody>
                    {recapRows.map((row: RecapRow) => (
                      <tr key={row.student_id}>
                        <th scope="row">
                          <span className="report-student">{row.student_name}</span>
                          <span className="report-nis">NIS {row.nis}</span>
                        </th>
                        <td>{row.class_name}</td>
                        {STATUS_ORDER.map((status) => <td key={status}>{row[status]}</td>)}
                        <td><strong>{row.total}</strong></td>
                        <td>{formatRate(row.attendance_rate)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {recapTotal > PAGE_SIZE ? (
              <div className="pagination">
                <span>
                  Menampilkan {(page - 1) * PAGE_SIZE + 1}–{Math.min(page * PAGE_SIZE, recapTotal)} dari {recapTotal} siswa
                </span>
                <div className="pagination-actions">
                  <button type="button" className="button-quiet button-compact" disabled={page <= 1} onClick={() => setPage((current) => Math.max(1, current - 1))}>
                    Sebelumnya
                  </button>
                  <span>Halaman {page} / {totalPages}</span>
                  <button type="button" className="button-quiet button-compact" disabled={page >= totalPages} onClick={() => setPage((current) => Math.min(totalPages, current + 1))}>
                    Berikutnya
                  </button>
                </div>
              </div>
            ) : null}
          </div>
        </>
      )}

      <p className="report-footnote">
        <Download size={14} aria-hidden="true" /> Untuk unduhan Excel, gunakan tab Harian atau Bulanan.
      </p>
    </>
  );
}
