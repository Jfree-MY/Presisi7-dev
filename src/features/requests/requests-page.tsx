import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  CalendarRange,
  CheckCircle2,
  ClipboardList,
  Clock3,
  Plus,
  Search,
  ShieldAlert,
  XCircle,
} from "lucide-react";
import { getSupabase } from "../../lib/supabase";
import { useAuth } from "../../app/auth-provider";
import type { AppRole } from "../master-data/queries";
import { useLeaveRequests, useRequestClasses, describeDayPart, type LeaveRequestRow, type LeaveRequestStatus, type LeaveRequestType } from "./queries";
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

export function RequestsPage() {
  const { user } = useAuth();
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

  useEffect(() => {
    setPage(1);
  }, [classFilter, dateFrom, dateTo]);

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

  return (
    <section className="page-content requests-page">
      <header className="page-heading">
        <div>
          <p className="eyebrow">PENGAJUAN</p>
          <h1>Izin &amp; sakit</h1>
          <p className="muted">
            {canReview
              ? "Keputusan akhir setelah pengajuan diverifikasi wali kelas. Persetujuan sehari penuh mengisi catatan kehadiran; izin setengah hari memperpanjang jendela scan dan menambah keterangan."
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
