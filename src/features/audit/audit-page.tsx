import { useEffect, useState } from "react";
import { AlertTriangle, Eye, History, LockKeyhole, RefreshCw } from "lucide-react";
import { auditActionGroups, auditActionLabel, auditSummary, auditTableLabel } from "./actions";
import { AuditDetailDialog } from "./audit-detail-dialog";
import { jakartaDateOffset, useAuditLogs, useAuditRole, type AuditLogRow } from "./queries";

const PAGE_SIZES = [25, 50, 100];
const MAX_RANGE_DAYS = 366;

const timestampFormatter = new Intl.DateTimeFormat("id-ID", {
  day: "numeric",
  month: "short",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  timeZone: "Asia/Jakarta",
});

const roleLabels: Record<string, string> = {
  admin: "Admin",
  kepala_sekolah: "Admin",
  petugas_tu: "Staff TU",
  petugas_piket: "Staff TU",
  wali_kelas: "Guru / Wali Kelas",
  siswa: "Siswa",
};

function formatTimestamp(value: string): string {
  return `${timestampFormatter.format(new Date(value))} WIB`;
}

function rangeDays(startDate: string, endDate: string): number {
  const start = new Date(`${startDate}T00:00:00Z`).getTime();
  const end = new Date(`${endDate}T00:00:00Z`).getTime();
  return Math.round((end - start) / 86_400_000);
}

export function AuditPage() {
  const roleQuery = useAuditRole();
  const role = roleQuery.data ?? null;
  const isAllowed = role === "admin" || role === "petugas_tu";

  const [startDate, setStartDate] = useState(() => jakartaDateOffset(-30));
  const [endDate, setEndDate] = useState(() => jakartaDateOffset(0));
  const [action, setAction] = useState("");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(50);
  const [detail, setDetail] = useState<AuditLogRow | null>(null);

  const invalidRange =
    !startDate || !endDate || endDate < startDate || rangeDays(startDate, endDate) > MAX_RANGE_DAYS;

  useEffect(() => {
    setPage(1);
  }, [startDate, endDate, action, pageSize]);

  const logsQuery = useAuditLogs(
    { startDate, endDate, action, page, pageSize },
    isAllowed && !invalidRange,
  );

  if (roleQuery.isLoading) {
    return (
      <section className="page-content audit-page" aria-busy="true">
        <div className="loading-block">Memeriksa akses audit...</div>
      </section>
    );
  }

  if (roleQuery.isError) {
    return (
      <section className="page-content audit-page">
        <div className="panel error-panel" role="alert">
          <AlertTriangle size={22} aria-hidden="true" />
          <div>
            <h1>Akses audit gagal diperiksa</h1>
            <p>Muat ulang halaman atau hubungi administrator sistem.</p>
          </div>
        </div>
      </section>
    );
  }

  if (!isAllowed) {
    return (
      <section className="page-content audit-page">
        <header className="page-heading">
          <div>
            <p className="eyebrow">AUDIT</p>
            <h1>Riwayat aktivitas</h1>
          </div>
        </header>
        <div className="panel empty-panel">
          <LockKeyhole size={26} aria-hidden="true" />
          <h2>Halaman ini hanya untuk Admin dan Staff TU</h2>
          <p className="muted">
            Riwayat audit memuat perubahan data operasional dan tindakan akun. Hubungi Admin sekolah bila Anda
            memerlukan akses.
          </p>
        </div>
      </section>
    );
  }

  const total = logsQuery.data?.total ?? 0;
  const rows = logsQuery.data?.logs ?? [];
  const totalPages = Math.max(1, Math.ceil(total / pageSize));

  return (
    <section className="page-content audit-page">
      <header className="page-heading">
        <div>
          <p className="eyebrow">AUDIT</p>
          <h1>Riwayat aktivitas</h1>
          <p className="muted">
            {role === "admin"
              ? "Seluruh perubahan data, tindakan akun, kehadiran, QR, dan perangkat tercatat di sini."
              : "Staff TU melihat riwayat kehadiran, pengajuan izin/sakit, dan kartu QR."}
          </p>
        </div>
      </header>

      <section className="panel audit-filter-panel" aria-labelledby="audit-filter-title">
        <div className="panel-head">
          <div>
            <h2 id="audit-filter-title">Filter riwayat</h2>
            <p className="muted">Rentang maksimal {MAX_RANGE_DAYS} hari. Waktu memakai zona Asia/Jakarta.</p>
          </div>
        </div>

        <div className="audit-filters">
          <div className="form-field">
            <label className="field-label" htmlFor="audit-start">Dari tanggal</label>
            <input
              id="audit-start"
              type="date"
              value={startDate}
              max={endDate || undefined}
              onChange={(event) => setStartDate(event.target.value)}
            />
          </div>
          <div className="form-field">
            <label className="field-label" htmlFor="audit-end">Sampai tanggal</label>
            <input
              id="audit-end"
              type="date"
              value={endDate}
              min={startDate || undefined}
              onChange={(event) => setEndDate(event.target.value)}
            />
          </div>
          <div className="form-field">
            <label className="field-label" htmlFor="audit-action">Jenis aksi</label>
            <select id="audit-action" value={action} onChange={(event) => setAction(event.target.value)}>
              <option value="">Semua aksi</option>
              {auditActionGroups.map((group) => (
                <optgroup key={group.label} label={group.label}>
                  {group.actions.map((value) => (
                    <option key={value} value={value}>{auditActionLabel(value)}</option>
                  ))}
                </optgroup>
              ))}
            </select>
          </div>
          <div className="form-field">
            <label className="field-label" htmlFor="audit-page-size">Tampilkan</label>
            <select
              id="audit-page-size"
              value={pageSize}
              onChange={(event) => setPageSize(Number(event.target.value))}
            >
              {PAGE_SIZES.map((size) => (
                <option key={size} value={size}>{size} baris</option>
              ))}
            </select>
          </div>
        </div>

        {invalidRange ? (
          <p className="alert-warning" role="alert">
            <AlertTriangle size={15} aria-hidden="true" />
            Rentang tanggal tidak valid. Pastikan tanggal selesai tidak sebelum tanggal mulai dan maksimal{" "}
            {MAX_RANGE_DAYS} hari.
          </p>
        ) : null}
      </section>

      <section className="panel" aria-labelledby="audit-list-title">
        <div className="panel-head">
          <div>
            <h2 id="audit-list-title">Catatan audit</h2>
            <p className="muted">{total} catatan pada filter ini.</p>
          </div>
          <button
            type="button"
            className="button-quiet button-compact"
            onClick={() => void logsQuery.refetch()}
            disabled={logsQuery.isFetching || invalidRange}
          >
            <RefreshCw size={14} aria-hidden="true" /> Muat ulang
          </button>
        </div>

        {invalidRange ? (
          <div className="empty-panel empty-panel-compact">
            <History size={24} aria-hidden="true" />
            <h3>Perbaiki rentang tanggal</h3>
            <p className="muted">Riwayat akan dimuat setelah filter tanggal valid.</p>
          </div>
        ) : logsQuery.isLoading ? (
          <p className="loading-block">Memuat riwayat audit...</p>
        ) : logsQuery.isError ? (
          <div className="inline-error" role="alert">
            <p>Riwayat audit gagal dimuat.</p>
            <button type="button" className="button-quiet" onClick={() => void logsQuery.refetch()}>
              Coba lagi
            </button>
          </div>
        ) : rows.length === 0 ? (
          <div className="empty-panel empty-panel-compact">
            <History size={24} aria-hidden="true" />
            <h3>Tidak ada catatan</h3>
            <p className="muted">Belum ada aktivitas pada rentang dan jenis aksi ini.</p>
          </div>
        ) : (
          <div className="table-scroll">
            <table className="account-table audit-table">
              <caption className="sr-only">Riwayat audit aktivitas</caption>
              <thead>
                <tr>
                  <th scope="col">Waktu</th>
                  <th scope="col">Aktor</th>
                  <th scope="col">Aksi</th>
                  <th scope="col">Objek</th>
                  <th scope="col">Ringkasan</th>
                  <th scope="col">Detail</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((log) => (
                  <tr key={log.id}>
                    <td className="audit-time">{formatTimestamp(log.created_at)}</td>
                    <td>
                      <span className="audit-actor">{log.actor_name ?? "Sistem"}</span>
                      <span className="audit-role">
                        {log.actor_role_snapshot ? roleLabels[log.actor_role_snapshot] ?? log.actor_role_snapshot : "-"}
                      </span>
                    </td>
                    <td>
                      <span className="audit-action">{auditActionLabel(log.action)}</span>
                      <code className="audit-code">{log.action}</code>
                    </td>
                    <td className="audit-object">
                      {auditTableLabel(log.table_name)}
                      {log.record_id ? <span className="audit-record">{log.record_id.slice(0, 8)}</span> : null}
                    </td>
                    <td className="audit-summary">{auditSummary(log)}</td>
                    <td>
                      <button
                        type="button"
                        className="button-quiet button-compact"
                        onClick={() => setDetail(log)}
                      >
                        <Eye size={14} aria-hidden="true" /> Detail
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {!invalidRange && total > pageSize ? (
          <div className="pagination">
            <span>
              Menampilkan {(page - 1) * pageSize + 1} - {Math.min(page * pageSize, total)} dari {total} catatan
            </span>
            <div className="pagination-actions">
              <button
                type="button"
                className="button-quiet button-compact"
                disabled={page <= 1}
                onClick={() => setPage((current) => Math.max(1, current - 1))}
              >
                Sebelumnya
              </button>
              <span>Halaman {page} / {totalPages}</span>
              <button
                type="button"
                className="button-quiet button-compact"
                disabled={page >= totalPages}
                onClick={() => setPage((current) => Math.min(totalPages, current + 1))}
              >
                Berikutnya
              </button>
            </div>
          </div>
        ) : null}
      </section>

      <AuditDetailDialog log={detail} onClose={() => setDetail(null)} />
    </section>
  );
}
