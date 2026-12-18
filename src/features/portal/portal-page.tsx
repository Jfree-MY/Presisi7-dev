import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import {
  AlertTriangle,
  CalendarClock,
  CalendarDays,
  CheckCircle2,
  ClipboardList,
  Clock3,
  LockKeyhole,
  Plus,
  XCircle,
} from "lucide-react";
import { useLeaveRequests, describeDayPart, type LeaveRequestStatus, type LeaveRequestType } from "../requests/queries";
import { PENDING_LATE_ARRIVAL_NOTE } from "../requests/late-arrival";
import { RequestDialog } from "../requests/request-dialog";
import { useSchoolFormula } from "../../lib/school-settings";
import {
  formatPortalDate,
  formatPortalTime,
  usePortalAttendance,
  usePortalProfile,
  usePortalRole,
  usePortalSchedule,
  usePortalToday,
} from "./queries";
import {
  currentJakartaMonth,
  jakartaDayOfWeek,
  jakartaToday,
  summarizeAttendance,
  type PortalAttendanceStatus,
} from "./summary";
import { PasswordChangePanel } from "./password-change-panel";

const dayLabels = ["Senin", "Selasa", "Rabu", "Kamis", "Jumat", "Sabtu", "Minggu"];

const statusLabels: Record<PortalAttendanceStatus, string> = {
  hadir: "Hadir",
  terlambat: "Terlambat",
  izin: "Izin",
  sakit: "Sakit",
  alpa: "Alpa",
  bolos: "Bolos",
};

const requestStatusMeta: Record<
  LeaveRequestStatus,
  { label: string; className: string; icon: typeof Clock3 }
> = {
  pending: { label: "Menunggu", className: "req-status-pending", icon: Clock3 },
  approved: { label: "Disetujui", className: "req-status-approved", icon: CheckCircle2 },
  rejected: { label: "Ditolak", className: "req-status-rejected", icon: XCircle },
};

const shortDate = new Intl.DateTimeFormat("id-ID", {
  day: "numeric",
  month: "short",
  year: "numeric",
  timeZone: "UTC",
});

function formatMonth(month: string): string {
  return new Intl.DateTimeFormat("id-ID", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(`${month}-01T00:00:00Z`));
}

function formatShortDate(value: string): string {
  return shortDate.format(new Date(`${value}T00:00:00Z`));
}

function timeSlot(value: string | null): string {
  return value ? value.slice(0, 5) : "-";
}

export function PortalPage() {
  const roleQuery = usePortalRole();
  const isStudent = roleQuery.data === "siswa";
  const profileQuery = usePortalProfile(isStudent);
  const profile = profileQuery.data ?? null;
  const [month, setMonth] = useState(currentJakartaMonth);
  const [submitOpen, setSubmitOpen] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const formulaQuery = useSchoolFormula(isStudent);
  const attendanceQuery = usePortalAttendance(profile?.studentId ?? null, month, isStudent);
  const todayQuery = usePortalToday(profile?.studentId ?? null, isStudent);
  const scheduleQuery = usePortalSchedule(profile?.classId ?? null, isStudent);
  const requestsQuery = useLeaveRequests(
    {
      status: "all",
      requestType: "all" as LeaveRequestType | "all",
      search: "",
      classId: "",
      startDate: "",
      endDate: "",
      page: 1,
      pageSize: 5,
    },
    isStudent,
  );

  const formula = formulaQuery.data ?? "hadir_plus_terlambat";
  const records = useMemo(() => attendanceQuery.data?.records ?? [], [attendanceQuery.data]);
  const summary = useMemo(() => summarizeAttendance(records, formula), [records, formula]);
  const todayRecord = todayQuery.data ?? null;
  const todaySchedule =
    scheduleQuery.data?.find((day) => day.dayOfWeek === jakartaDayOfWeek())?.schedule ?? null;
  const requests = requestsQuery.data?.requests ?? [];

  const monthLabel = formatMonth(month);
  const rateLabel = summary.rate === null ? "-" : `${summary.rate.toFixed(1)}%`;

  if (roleQuery.isLoading) {
    return (
      <section className="page-content portal-page" aria-busy="true">
        <div className="loading-block">Memuat portal siswa...</div>
      </section>
    );
  }

  if (roleQuery.isError) {
    return (
      <section className="page-content portal-page">
        <div className="panel error-panel" role="alert">
          <AlertTriangle size={22} aria-hidden="true" />
          <div>
            <h1>Portal gagal dimuat</h1>
            <p>Muat ulang halaman atau hubungi administrator sistem.</p>
          </div>
        </div>
      </section>
    );
  }

  if (!isStudent) {
    return (
      <section className="page-content portal-page">
        <header className="page-heading">
          <div>
            <p className="eyebrow">PORTAL SISWA</p>
            <h1>Kehadiran saya</h1>
          </div>
        </header>
        <div className="panel empty-panel">
          <LockKeyhole size={26} aria-hidden="true" />
          <h2>Portal hanya untuk akun siswa</h2>
          <p className="muted">
            Akun master memakai halaman dashboard, laporan, dan pengajuan. Portal pribadi dibuka memakai akun
            siswa.
          </p>
        </div>
      </section>
    );
  }

  if (profileQuery.isLoading) {
    return (
      <section className="page-content portal-page" aria-busy="true">
        <div className="loading-block">Memuat data siswa...</div>
      </section>
    );
  }

  if (profileQuery.isError) {
    return (
      <section className="page-content portal-page">
        <div className="panel error-panel" role="alert">
          <AlertTriangle size={22} aria-hidden="true" />
          <div>
            <h1>Data siswa gagal dimuat</h1>
            <p>Coba muat ulang. Bila masalah berlanjut, hubungi admin sekolah.</p>
            <button type="button" className="button-quiet" onClick={() => void profileQuery.refetch()}>
              Coba lagi
            </button>
          </div>
        </div>
      </section>
    );
  }

  if (!profile) {
    return (
      <section className="page-content portal-page">
        <header className="page-heading">
          <div>
            <p className="eyebrow">PORTAL SISWA</p>
            <h1>Kehadiran saya</h1>
          </div>
        </header>
        <div className="panel empty-panel">
          <ClipboardList size={26} aria-hidden="true" />
          <h2>Akun belum terhubung ke data siswa</h2>
          <p className="muted">
            Hubungi admin sekolah untuk menghubungkan akun login ini dengan data siswa Anda.
          </p>
        </div>
      </section>
    );
  }

  const firstName = profile.fullName.split(" ")[0] ?? profile.fullName;

  return (
    <section className="page-content portal-page">
      <header className="page-heading">
        <div>
          <p className="eyebrow">PORTAL SISWA</p>
          <h1>Kehadiran saya</h1>
          <p className="muted">
            Riwayat kehadiran, jadwal, dan pengajuan izin/sakit pribadi dalam satu tempat.
          </p>
        </div>
        <button type="button" className="button-primary page-action" onClick={() => setSubmitOpen(true)}>
          <Plus size={16} aria-hidden="true" /> Ajukan izin/sakit
        </button>
      </header>

      {notice ? (
        <p className="alert-success" role="status">
          <CheckCircle2 size={16} aria-hidden="true" /> {notice}
          <button type="button" className="link-button" onClick={() => setNotice(null)}>Tutup</button>
        </p>
      ) : null}

      <section className="panel portal-hero" aria-labelledby="portal-hero-title">
        <div className="portal-identity">
          <p className="eyebrow">SELAMAT DATANG</p>
          <h2 id="portal-hero-title">Halo, {firstName}</h2>
          <p className="portal-identity-line">
            <span>{profile.fullName}</span>
            <span>NIS {profile.nis}</span>
            <span>{profile.className ?? "Belum ditetapkan"}</span>
            <span>{profile.academicYearName ?? "Tahun ajaran belum aktif"}</span>
          </p>
          <div className="portal-today">
            <span className="portal-today-label">Status hari ini</span>
            {todayRecord ? (
              <>
                <span className={`att-status att-status-${todayRecord.status}`}>
                  {statusLabels[todayRecord.status]}
                </span>
                <span className="muted">
                  Masuk {formatPortalTime(todayRecord.checkInAt)} · Pulang {formatPortalTime(todayRecord.checkOutAt)}
                </span>
              </>
            ) : (
              <span className="att-status att-status-belum">Belum ada catatan</span>
            )}
          </div>
        </div>

        <div className="portal-rate" aria-label={`Tingkat kehadiran ${monthLabel}`}>
          <span>Tingkat kehadiran</span>
          <strong>{rateLabel}</strong>
          <small>{monthLabel} · {summary.recorded} hari tercatat</small>
        </div>
      </section>

      <div className="portal-grid">
        <section className="panel portal-history" aria-labelledby="portal-history-title">
          <div className="panel-head">
            <div>
              <h2 id="portal-history-title">Riwayat kehadiran</h2>
              <p className="muted">Rekap {monthLabel}. Perubahan status hanya lewat pengajuan yang disetujui.</p>
            </div>
            <div className="portal-month">
              <label className="field-label" htmlFor="portal-month">Bulan</label>
              <input
                id="portal-month"
                type="month"
                value={month}
                max={currentJakartaMonth()}
                onChange={(event) => {
                  if (event.target.value) setMonth(event.target.value);
                }}
              />
            </div>
          </div>

          <dl className="portal-stat-grid">
            <div><dt>Hadir</dt><dd>{summary.hadir}</dd></div>
            <div><dt>Terlambat</dt><dd>{summary.terlambat}</dd></div>
            <div><dt>Izin</dt><dd>{summary.izin}</dd></div>
            <div><dt>Sakit</dt><dd>{summary.sakit}</dd></div>
            <div><dt>Alpa</dt><dd>{summary.alpa}</dd></div>
            <div><dt>Bolos</dt><dd>{summary.bolos}</dd></div>
          </dl>

          {attendanceQuery.isLoading ? (
            <p className="loading-block">Memuat riwayat kehadiran...</p>
          ) : attendanceQuery.isError ? (
            <div className="inline-error" role="alert">
              <p>Riwayat kehadiran gagal dimuat.</p>
              <button type="button" className="button-quiet" onClick={() => void attendanceQuery.refetch()}>
                Coba lagi
              </button>
            </div>
          ) : records.length === 0 ? (
            <div className="empty-panel empty-panel-compact">
              <CalendarDays size={24} aria-hidden="true" />
              <h3>Belum ada catatan</h3>
              <p className="muted">Belum ada catatan kehadiran pada {monthLabel}.</p>
            </div>
          ) : (
            <div className="table-scroll">
              <table className="portal-table">
                <caption className="sr-only">Riwayat kehadiran {monthLabel}</caption>
                <thead>
                  <tr>
                    <th scope="col">Tanggal</th>
                    <th scope="col">Status</th>
                    <th scope="col">Masuk</th>
                    <th scope="col">Pulang</th>
                  </tr>
                </thead>
                <tbody>
                  {records.map((record) => (
                    <tr key={record.date} className={record.date === jakartaToday() ? "portal-row-today" : undefined}>
                      <th scope="row">{formatPortalDate(record.date)}</th>
                      <td>
                        <span className={`att-status att-status-${record.status}`}>
                          {statusLabels[record.status]}
                        </span>
                      </td>
                      <td>{formatPortalTime(record.checkInAt)}</td>
                      <td>{formatPortalTime(record.checkOutAt)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        <div className="portal-side">
          <section className="panel" aria-labelledby="portal-schedule-title">
            <div className="panel-head">
              <div>
                <h2 id="portal-schedule-title">
                  <CalendarClock size={16} aria-hidden="true" /> Jadwal saya
                </h2>
                <p className="muted">
                  {profile.className ? `Jadwal ${profile.className} dan default sekolah.` : "Jadwal default sekolah."}
                </p>
              </div>
            </div>

            {scheduleQuery.isLoading ? (
              <p className="loading-block">Memuat jadwal...</p>
            ) : scheduleQuery.isError ? (
              <p className="inline-error">Jadwal gagal dimuat.</p>
            ) : (
              <ul className="portal-schedule-list">
                {dayLabels.map((label, index) => {
                  const dayOfWeek = index + 1;
                  const item = scheduleQuery.data?.find((day) => day.dayOfWeek === dayOfWeek);
                  const row = item?.schedule ?? null;
                  const isToday = dayOfWeek === jakartaDayOfWeek();
                  return (
                    <li key={dayOfWeek} className={isToday ? "today" : undefined}>
                      <span className="portal-schedule-day">{label}</span>
                      {row ? (
                        <span>
                          {timeSlot(row.check_in_start)} - {timeSlot(row.check_in_end)}
                          {row.check_out_start ? ` · pulang ${timeSlot(row.check_out_start)}` : ""}
                        </span>
                      ) : (
                        <span className="muted">Belum diatur</span>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}

            {todaySchedule ? (
              <p className="hint-block">
                Masuk hari ini {timeSlot(todaySchedule.check_in_start)} - {timeSlot(todaySchedule.check_in_end)}.
                Batas tepat waktu {timeSlot(todaySchedule.on_time_until)}.
              </p>
            ) : null}
          </section>

          <section className="panel" aria-labelledby="portal-requests-title">
            <div className="panel-head">
              <div>
                <h2 id="portal-requests-title">
                  <ClipboardList size={16} aria-hidden="true" /> Pengajuan saya
                </h2>
                <p className="muted">Lima pengajuan terbaru dan status review-nya.</p>
              </div>
            </div>

            {requestsQuery.isLoading ? (
              <p className="loading-block">Memuat pengajuan...</p>
            ) : requestsQuery.isError ? (
              <p className="inline-error">Pengajuan gagal dimuat.</p>
            ) : requests.length === 0 ? (
              <div className="empty-panel empty-panel-compact">
                <ClipboardList size={22} aria-hidden="true" />
                <h3>Belum ada pengajuan</h3>
                <p className="muted">Ajukan izin atau sakit lewat tombol di atas.</p>
              </div>
            ) : (
              <ul className="portal-request-list">
                {requests.map((request) => {
                  const meta =
                    request.status === "pending"
                      ? request.verified_at
                        ? { label: "Menunggu TU", className: "req-status-pending", icon: Clock3 }
                        : { label: "Menunggu wali", className: "req-status-pending", icon: Clock3 }
                      : requestStatusMeta[request.status];
                  const StatusIcon = meta.icon;
                  return (
                    <li key={request.request_id}>
                      <div>
                        <strong>
                          {request.request_type === "izin" ? "Izin" : "Sakit"} · {formatShortDate(request.start_date)}
                          {request.end_date !== request.start_date ? ` - ${formatShortDate(request.end_date)}` : ""}
                        </strong>
                        <span className="muted">{request.reason}</span>
                        {request.day_part !== "full_day" ? (
                          <span className="muted portal-request-scope">
                            {describeDayPart(request.day_part, request.partial_at)}
                          </span>
                        ) : null}
                        {request.day_part === "late_arrival" && request.status === "pending" && request.verified_at ? (
                          <span className="muted portal-request-scope">
                            Laporan: belum dicatat · {PENDING_LATE_ARRIVAL_NOTE}
                          </span>
                        ) : null}
                      </div>
                      <span className={`req-status ${meta.className}`}>
                        <StatusIcon size={13} aria-hidden="true" /> {meta.label}
                      </span>
                    </li>
                  );
                })}
              </ul>
            )}

            <Link className="text-link" to="/pengajuan">
              Lihat semua pengajuan
            </Link>
          </section>

          <PasswordChangePanel />
        </div>
      </div>

      {profile ? (
        <RequestDialog
          open={submitOpen}
          onClose={() => setSubmitOpen(false)}
          onSaved={(saved) => {
            setNotice(saved);
            void requestsQuery.refetch();
          }}
          fixedStudent={{
            studentId: profile.studentId,
            studentName: profile.fullName,
            className: profile.className ?? "Belum ditetapkan",
          }}
        />
      ) : null}
    </section>
  );
}
