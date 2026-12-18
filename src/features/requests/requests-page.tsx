import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  CalendarRange,
  CheckCircle2,
  ClipboardList,
  Clock3,
  Plus,
  Search,
  ShieldAlert,
  Trash2,
  XCircle,
} from "lucide-react";
import { getSupabase } from "../../lib/supabase";
import { useAuth } from "../../app/auth-provider";
import type { AppRole } from "../master-data/queries";
import { useLeaveRequests, useRequestClasses, describeDayPart, type LeaveRequestRow, type LeaveRequestStatus, type LeaveRequestType } from "./queries";
import { PENDING_LATE_ARRIVAL_NOTE } from "./late-arrival";
import { DeleteRequestsDialog } from "./delete-requests-dialog";
import type { LeaveRequestDeleteResult } from "./delete-requests-range";
import { RequestDialog } from "./request-dialog";
import { ReviewDialog, type ReviewDecision } from "./review-dialog";

const PAGE_SIZE = 25;

const dateFormatter = new Intl.DateTimeFormat("id-ID", {
  day: "numeric",
  month: "short",
  year: "numeric",
  timeZone: "UTC",
});

const timestampFormatter = new Intl.DateTimeFormat("id-ID", {
  day: "numeric",
  month: "short",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  timeZone: "Asia/Jakarta",
});

function formatDate(value: string): string {
  return dateFormatter.format(new Date(`${value}T00:00:00Z`));
}

function formatTimestamp(value: string | null): string {
  if (!value) return "-";
  return `${timestampFormatter.format(new Date(value))} WIB`;
}

function useMyRole() {
  return useQuery({
    queryKey: ["my-role"],
    queryFn: async (): Promise<AppRole | null> => {
      const { data, error } = await getSupabase().rpc("get_my_role");
      if (error) throw error;
      return (data ?? null) as AppRole | null;
    },
  });
}

const statusMeta: Record<LeaveRequestStatus, { label: string; className: string; icon: typeof Clock3 }> = {
  pending: { label: "Menunggu", className: "req-status-pending", icon: Clock3 },
  approved: { label: "Disetujui", className: "req-status-approved", icon: CheckCircle2 },
  rejected: { label: "Ditolak", className: "req-status-rejected", icon: XCircle },
};

const statusTabs: { value: LeaveRequestStatus | "all"; label: string }[] = [
  { value: "pending", label: "Menunggu" },
  { value: "approved", label: "Disetujui" },
  { value: "rejected", label: "Ditolak" },
  { value: "all", label: "Semua" },
];

const deleteStatusLabels: Record<LeaveRequestStatus | "all", string> = {
  all: "Semua status",
  pending: "Menunggu",
  approved: "Disetujui",
  rejected: "Ditolak",
};

const deleteTypeLabels: Record<LeaveRequestType | "all", string> = {
  all: "Semua jenis",
  izin: "Izin",
  sakit: "Sakit",
};

const numberFormatter = new Intl.NumberFormat("id-ID");

export function RequestsPage() {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const roleQuery = useMyRole();
  const role = roleQuery.data ?? null;

  const [status, setStatus] = useState<LeaveRequestStatus | "all">("pending");
  const [requestType, setRequestType] = useState<LeaveRequestType | "all">("all");
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [classFilter, setClassFilter] = useState("");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [page, setPage] = useState(1);
  const [message, setMessage] = useState<string | null>(null);
  const [deleteStatus, setDeleteStatus] = useState<LeaveRequestStatus | "all">("all");
  const [deleteType, setDeleteType] = useState<LeaveRequestType | "all">("all");
  const [deleteClassId, setDeleteClassId] = useState("");
  const [deleteNotice, setDeleteNotice] = useState<string | null>(null);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [submitOpen, setSubmitOpen] = useState(false);
  const [review, setReview] = useState<{ request: LeaveRequestRow; decision: ReviewDecision } | null>(null);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedSearch(search.trim());
      setPage(1);
    }, 300);
    return () => window.clearTimeout(timer);
  }, [search]);

  useEffect(() => {
    setPage(1);
  }, [status, requestType]);

  const canReview = role === "admin" || role === "petugas_tu";
  const canVerify = canReview || role === "wali_kelas";
  const canSubmit = canReview || role === "wali_kelas" || role === "siswa";
  const isAllowed = canSubmit;
  const isAdmin = role === "admin";
  const classesQuery = useRequestClasses(isAdmin);
  const dateFilterInvalid =
    Boolean(dateFrom || dateTo) && (!dateFrom || !dateTo || dateTo < dateFrom);
  const dateRangeValid = Boolean(dateFrom && dateTo && dateTo >= dateFrom);

  useEffect(() => {
    setPage(1);
    setDeleteNotice(null);
  }, [classFilter, dateFrom, dateTo]);

  useEffect(() => {
    setDeleteNotice(null);
  }, [deleteStatus, deleteType, deleteClassId]);

  const requestsQuery = useLeaveRequests(
    {
      status,
      requestType,
      search: debouncedSearch,
      classId: isAdmin ? classFilter : "",
      startDate: isAdmin ? dateFrom : "",
      endDate: isAdmin ? dateTo : "",
      page,
      pageSize: PAGE_SIZE,
    },
    !dateFilterInvalid,
  );

  if (roleQuery.isLoading) {
    return (
      <section className="page-content requests-page" aria-busy="true">
        <div className="loading-block">Memuat hak akses...</div>
      </section>
    );
  }

  if (!isAllowed) {
    return (
      <section className="page-content requests-page">
        <header className="page-heading">
          <div>
            <p className="eyebrow">PENGAJUAN</p>
            <h1>Izin &amp; sakit</h1>
          </div>
        </header>
        <div className="panel empty-panel">
          <ShieldAlert size={26} aria-hidden="true" />
          <h2>Halaman ini tidak tersedia untuk role Anda</h2>
          <p className="muted">
            Pengajuan izin/sakit dikelola oleh Admin, Staff TU, Guru/Wali Kelas, dan siswa yang memiliki akun portal.
          </p>
        </div>
      </section>
    );
  }

  const total = requestsQuery.data?.total ?? 0;
  const rows = requestsQuery.data?.requests ?? [];
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const deleteClassName =
    (classesQuery.data ?? []).find((item) => item.id === deleteClassId)?.name ??
    "Semua kelas";
  const deleteFilterSummary = `status ${deleteStatusLabels[deleteStatus].toLowerCase()}, jenis ${deleteTypeLabels[deleteType].toLowerCase()}, kelas ${deleteClassName.toLowerCase()}`;

  const handleDeleted = async (result: LeaveRequestDeleteResult) => {
    setDeleteOpen(false);
    const cleanupFailed = result.attachment_cleanup_failed
      ? " Sebagian lampiran mungkin masih tersimpan dan perlu dibersihkan manual."
      : "";
    const detached =
      result.attendance_detached > 0
        ? ` ${numberFormatter.format(result.attendance_detached)} tautan kehadiran dilepas tanpa menghapus catatan kehadiran.`
        : "";
    const filtered =
      result.status !== "all" ||
      result.request_type !== "all" ||
      Boolean(result.class_id);
    setDeleteNotice(
      `${numberFormatter.format(result.requests)} riwayat pengajuan dan ` +
        `${numberFormatter.format(result.attachments)} lampiran pada ${formatDate(result.start_date)} ` +
        `sampai ${formatDate(result.end_date)}${filtered ? " sesuai filter" : ""} sudah dihapus.${detached}${cleanupFailed}`,
    );
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["leave-requests"] }),
      queryClient.invalidateQueries({ queryKey: ["dashboard-summary"] }),
      queryClient.invalidateQueries({ queryKey: ["dashboard-trend"] }),
      queryClient.invalidateQueries({ queryKey: ["dashboard-pending-requests"] }),
      queryClient.invalidateQueries({ queryKey: ["attendance-daily"] }),
      queryClient.invalidateQueries({ queryKey: ["attendance-monthly"] }),
      queryClient.invalidateQueries({ queryKey: ["attendance-summary"] }),
      queryClient.invalidateQueries({ queryKey: ["attendance-recap"] }),
      queryClient.invalidateQueries({ queryKey: ["portal-attendance"] }),
      queryClient.invalidateQueries({ queryKey: ["portal-today"] }),
      queryClient.invalidateQueries({ queryKey: ["audit-logs"] }),
      queryClient.invalidateQueries({ queryKey: ["notifications"] }),
      queryClient.invalidateQueries({ queryKey: ["notifications-unread"] }),
    ]);
  };

  return (
    <section className="page-content requests-page">
      <header className="page-heading">
        <div>
          <p className="eyebrow">PENGAJUAN</p>
          <h1>Izin &amp; sakit</h1>
          <p className="muted">
            {canReview
              ? "Keputusan akhir setelah pengajuan diverifikasi wali kelas. Persetujuan sehari penuh mengisi catatan kehadiran; izin datang terlambat tercatat Terlambat dengan batas jam scan masuk dan pulang."
              : role === "wali_kelas"
                ? "Verifikasi pengajuan kelas binaan Anda, lalu teruskan ke TU/Admin untuk keputusan akhir."
                : "Pantau status pengajuan izin/sakit Anda beserta tahap verifikasinya."}
          </p>
        </div>
        {canSubmit ? (
          <button type="button" className="button-primary page-action" onClick={() => setSubmitOpen(true)}>
            <Plus size={16} aria-hidden="true" /> Ajukan izin/sakit
          </button>
        ) : null}
      </header>

      {message ? (
        <p className="alert-success" role="status">
          <CheckCircle2 size={16} aria-hidden="true" /> {message}
          <button type="button" className="link-button" onClick={() => setMessage(null)}>Tutup</button>
        </p>
      ) : null}

      <div className="panel">
        <div className="request-toolbar">
          <div className="request-tabs" role="tablist" aria-label="Filter status pengajuan">
            {statusTabs.map((tab) => (
              <button
                key={tab.value}
                type="button"
                role="tab"
                aria-selected={status === tab.value}
                className={status === tab.value ? "request-tab active" : "request-tab"}
                onClick={() => setStatus(tab.value)}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="request-filters">
            <label className="search-input">
              <Search size={16} aria-hidden="true" />
              <input
                type="search"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Cari nama atau NIS"
                aria-label="Cari siswa"
              />
            </label>
            <select
              value={requestType}
              onChange={(event) => setRequestType(event.target.value as LeaveRequestType | "all")}
              aria-label="Filter jenis pengajuan"
            >
              <option value="all">Semua jenis</option>
              <option value="izin">Izin</option>
              <option value="sakit">Sakit</option>
            </select>
          </div>
        </div>

        {isAdmin ? (
          <div className="request-admin-filters">
            <div className="form-field">
              <label className="field-label" htmlFor="request-class-filter">Kelas</label>
              <select
                id="request-class-filter"
                value={classFilter}
                onChange={(event) => setClassFilter(event.target.value)}
                disabled={classesQuery.isLoading}
              >
                <option value="">Semua kelas</option>
                {(classesQuery.data ?? []).map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.name}{item.academicYearName ? ` · ${item.academicYearName}` : ""}
                  </option>
                ))}
              </select>
            </div>
            <div className="form-field">
              <label className="field-label" htmlFor="request-date-from">Dari tanggal</label>
              <input
                id="request-date-from"
                type="date"
                value={dateFrom}
                max={dateTo || undefined}
                onChange={(event) => setDateFrom(event.target.value)}
              />
            </div>
            <div className="form-field">
              <label className="field-label" htmlFor="request-date-to">Sampai tanggal</label>
              <input
                id="request-date-to"
                type="date"
                value={dateTo}
                min={dateFrom || undefined}
                onChange={(event) => setDateTo(event.target.value)}
              />
            </div>
            {classFilter || dateFrom || dateTo ? (
              <button
                type="button"
                className="button-quiet button-compact"
                onClick={() => {
                  setClassFilter("");
                  setDateFrom("");
                  setDateTo("");
                }}
              >
                Reset filter
              </button>
            ) : null}
          </div>
        ) : null}

        {isAdmin && dateFilterInvalid ? (
          <p className="alert-warning request-filter-warning" role="alert">
            <CalendarRange size={15} aria-hidden="true" />
            Lengkapi tanggal mulai dan selesai. Tanggal selesai tidak boleh sebelum tanggal mulai.
          </p>
        ) : null}

        {isAdmin ? (
          <section className="panel request-danger-panel" aria-labelledby="request-delete-title">
            <div className="panel-head">
              <div>
                <h2 id="request-delete-title">
                  <Trash2 size={17} aria-hidden="true" /> Hapus riwayat pengajuan
                </h2>
                <p className="muted">
                  {dateRangeValid
                    ? `Menghapus pengajuan pada rentang ${formatDate(dateFrom)} sampai ${formatDate(dateTo)} dengan ${deleteFilterSummary}. Filter di panel ini yang membatasi penghapusan; filter daftar di atas tidak memengaruhi.`
                    : "Isi tanggal mulai dan selesai di atas untuk mengaktifkan penghapusan riwayat pengajuan."}
                </p>
              </div>
              <button
                type="button"
                className="button-danger"
                onClick={() => {
                  setDeleteNotice(null);
                  setDeleteOpen(true);
                }}
                disabled={!dateRangeValid}
              >
                <Trash2 size={15} aria-hidden="true" /> Hapus data rentang
              </button>
            </div>
            <div className="request-admin-filters request-danger-filters">
              <div className="form-field">
                <label className="field-label" htmlFor="request-delete-status">
                  Status yang dihapus
                </label>
                <select
                  id="request-delete-status"
                  value={deleteStatus}
                  onChange={(event) =>
                    setDeleteStatus(event.target.value as LeaveRequestStatus | "all")
                  }
                >
                  <option value="all">Semua status</option>
                  <option value="pending">Menunggu</option>
                  <option value="approved">Disetujui</option>
                  <option value="rejected">Ditolak</option>
                </select>
              </div>
              <div className="form-field">
                <label className="field-label" htmlFor="request-delete-type">
                  Jenis pengajuan
                </label>
                <select
                  id="request-delete-type"
                  value={deleteType}
                  onChange={(event) =>
                    setDeleteType(event.target.value as LeaveRequestType | "all")
                  }
                >
                  <option value="all">Semua jenis</option>
                  <option value="izin">Izin</option>
                  <option value="sakit">Sakit</option>
                </select>
              </div>
              <div className="form-field">
                <label className="field-label" htmlFor="request-delete-class">
                  Kelas
                </label>
                <select
                  id="request-delete-class"
                  value={deleteClassId}
                  onChange={(event) => setDeleteClassId(event.target.value)}
                  disabled={classesQuery.isLoading}
                >
                  <option value="">Semua kelas</option>
                  {(classesQuery.data ?? []).map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.name}{item.academicYearName ? ` - ${item.academicYearName}` : ""}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            {deleteNotice ? (
              <p className="alert-success" role="status">
                {deleteNotice}
              </p>
            ) : (
              <p className="backup-hint">
                Tindakan permanen. Pengajuan dan lampirannya dihapus dari database serta penyimpanan.
                Catatan kehadiran, data siswa, kelas, dan akun tidak ikut terhapus. Alasan dan jumlah
                data yang dihapus tercatat di audit.
              </p>
            )}
          </section>
        ) : null}

        {deleteOpen && dateRangeValid ? (
          <DeleteRequestsDialog
            startDate={dateFrom}
            endDate={dateTo}
            status={deleteStatus}
            requestType={deleteType}
            classId={deleteClassId}
            className={deleteClassName}
            onClose={() => setDeleteOpen(false)}
            onDeleted={handleDeleted}
          />
        ) : null}

        {dateFilterInvalid ? (
          <div className="empty-panel empty-panel-compact">
            <CalendarRange size={24} aria-hidden="true" />
            <h3>Filter tanggal belum lengkap</h3>
            <p className="muted">Isi kedua tanggal, lalu riwayat pengajuan akan dimuat.</p>
          </div>
        ) : requestsQuery.isLoading ? (
          <p className="loading-block">Memuat pengajuan...</p>
        ) : requestsQuery.isError ? (
          <div className="inline-error" role="alert">
            <p>Pengajuan gagal dimuat.</p>
            <button type="button" className="button-quiet" onClick={() => void requestsQuery.refetch()}>
              Coba lagi
            </button>
          </div>
        ) : rows.length === 0 ? (
          <div className="empty-panel empty-panel-compact">
            <ClipboardList size={24} aria-hidden="true" />
            <h3>Tidak ada pengajuan</h3>
            <p className="muted">
              {status === "pending"
                ? "Tidak ada pengajuan yang menunggu review."
                : "Belum ada pengajuan pada filter ini."}
            </p>
          </div>
        ) : (
          <ul className="request-list">
            {rows.map((row) => {
              const meta =
                row.status === "pending"
                  ? row.verified_at
                    ? { label: "Menunggu TU/Admin", className: "req-status-pending", icon: Clock3 }
                    : { label: "Menunggu wali", className: "req-status-pending", icon: Clock3 }
                  : statusMeta[row.status];
              const StatusIcon = meta.icon;
              return (
                <li key={row.request_id}>
                  <div className="request-main">
                    <div className="request-identity">
                      <strong>{row.student_name}</strong>
                      <span>{row.class_name} · NIS {row.nis}</span>
                    </div>
                    <span className={`req-type req-type-${row.request_type}`}>
                      {row.request_type === "izin" ? "Izin" : "Sakit"}
                    </span>
                  </div>

                  <div className="request-dates">
                    <strong>{formatDate(row.start_date)}{row.end_date !== row.start_date ? ` – ${formatDate(row.end_date)}` : ""}</strong>
                    <span>{row.reason}</span>
                    {row.day_part !== "full_day" ? (
                      <span className="req-scope">{describeDayPart(row.day_part, row.partial_at)}</span>
                    ) : null}
                  </div>

                  <div className="request-meta">
                    <span className={`req-status ${meta.className}`}>
                      <StatusIcon size={13} aria-hidden="true" /> {meta.label}
                    </span>
                    <span className="request-submitted">
                      Diajukan {row.submitted_by_name} · {formatTimestamp(row.created_at)}
                    </span>
                    {row.status !== "pending" ? (
                      <span className="request-submitted">
                        Direview {row.reviewed_by_name} · {formatTimestamp(row.reviewed_at)}
                      </span>
                    ) : null}
                    {row.verified_at ? (
                      <span className="request-submitted">
                        Diverifikasi {row.verified_by_name} · {formatTimestamp(row.verified_at)}
                      </span>
                    ) : null}
                    {row.verification_notes ? (
                      <span className="request-notes">Catatan verifikasi: {row.verification_notes}</span>
                    ) : null}
                    {row.day_part === "late_arrival" && row.status === "pending" && row.verified_at ? (
                      <span className="request-notes">
                        Laporan: belum dicatat · {PENDING_LATE_ARRIVAL_NOTE}
                      </span>
                    ) : null}
                    {row.review_notes ? <span className="request-notes">Catatan: {row.review_notes}</span> : null}
                  </div>

                  {row.status === "pending" ? (
                    <div className="request-actions">
                      {row.verified_at === null ? (
                        <>
                          {canVerify ? (
                            <button
                              type="button"
                              className="button-outline button-compact"
                              onClick={() => setReview({ request: row, decision: "verified" })}
                            >
                              <CheckCircle2 size={14} aria-hidden="true" /> Verifikasi
                            </button>
                          ) : null}
                          {canVerify ? (
                            <button
                              type="button"
                              className="button-quiet button-compact"
                              onClick={() => setReview({ request: row, decision: "rejected" })}
                            >
                              <XCircle size={14} aria-hidden="true" /> Tolak
                            </button>
                          ) : null}
                        </>
                      ) : canReview ? (
                        <>
                          <button
                            type="button"
                            className="button-outline button-compact"
                            onClick={() => setReview({ request: row, decision: "approved" })}
                          >
                            <CheckCircle2 size={14} aria-hidden="true" /> Setujui
                          </button>
                          <button
                            type="button"
                            className="button-quiet button-compact"
                            onClick={() => setReview({ request: row, decision: "rejected" })}
                          >
                            <XCircle size={14} aria-hidden="true" /> Tolak
                          </button>
                        </>
                      ) : null}
                    </div>
                  ) : null}
                </li>
              );
            })}
          </ul>
        )}

        {total > PAGE_SIZE ? (
          <div className="pagination">
            <span>
              Menampilkan {(page - 1) * PAGE_SIZE + 1}–{Math.min(page * PAGE_SIZE, total)} dari {total} pengajuan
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
      </div>

      <RequestDialog
        open={submitOpen}
        onClose={() => setSubmitOpen(false)}
        studentMode={role === "siswa"}
        onSaved={(saved) => {
          setMessage(saved);
          setStatus("pending");
          setPage(1);
        }}
      />

      <ReviewDialog
        open={Boolean(review)}
        request={review?.request ?? null}
        decision={review?.decision ?? "approved"}
        onClose={() => setReview(null)}
        onSaved={(saved) => {
          setMessage(saved);
          void requestsQuery.refetch();
        }}
      />

      {!user ? <p className="field-error">Sesi pengguna tidak ditemukan.</p> : null}
    </section>
  );
}
