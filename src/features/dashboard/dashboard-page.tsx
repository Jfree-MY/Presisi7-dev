import { lazy, Suspense, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link, Navigate } from "react-router-dom";
import {
  AlertTriangle,
  CalendarDays,
  CheckCircle2,
  Circle,
  ClipboardList,
  ScanLine,
  Users,
} from "lucide-react";
import { getSupabase } from "../../lib/supabase";
import { unwrapRpc } from "../../lib/rpc";
import { useSchoolFormula } from "../../lib/school-settings";
import { useSchoolBranding } from "../../app/branding-provider";
import { formatLevel } from "../../lib/branding";
import { SchoolLogo } from "../../components/branding/school-logo";
import { useMasterData } from "../master-data/queries";
import { SchedulerHealthPanel } from "./scheduler-health-panel";
import {
  addDays,
  buildTrendPoints,
  formatPercent,
  summarizeTrend,
  type TrendRow,
} from "./trend";

const TrendChart = lazy(() =>
  import("./trend-chart").then((module) => ({ default: module.TrendChart })),
);

const dayFormatter = new Intl.DateTimeFormat("id-ID", {
  weekday: "long",
  day: "numeric",
  month: "long",
  year: "numeric",
  timeZone: "Asia/Jakarta",
});

const statusLabels: Record<string, string> = {
  hadir: "Hadir",
  terlambat: "Terlambat",
  izin: "Izin",
  sakit: "Sakit",
  alpa: "Alpa",
  bolos: "Bolos",
};

function jakartaToday(): string {
  return new Intl.DateTimeFormat("en-CA", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    timeZone: "Asia/Jakarta",
  }).format(new Date());
}

export function DashboardPage() {
  const { branding } = useSchoolBranding();
  const master = useMasterData({ search: "", classId: null, page: 1, pageSize: 30 });
  const today = jakartaToday();
  const role = master.role;
  const canSeeSummary =
    role === "admin" || role === "petugas_tu" || role === "kepala_sekolah" || role === "wali_kelas";

  const summaryQuery = useQuery({
    queryKey: ["dashboard-summary", today, role],
    enabled: canSeeSummary,
    queryFn: async () => {
      const { data, error } = await getSupabase().rpc("rpc_school_attendance_summary", {
        p_start_date: today,
        p_end_date: today,
      });
      if (error) throw error;
      return unwrapRpc<{ totals: Record<string, number> }>(data);
    },
  });

  const canReviewRequests = role === "admin" || role === "petugas_tu";

  const [trendDays, setTrendDays] = useState(14);
  const trendStart = useMemo(() => addDays(today, -(trendDays - 1)), [today, trendDays]);
  const formulaQuery = useSchoolFormula(canSeeSummary);

  const trendQuery = useQuery({
    queryKey: ["dashboard-trend", trendStart, today, role],
    enabled: canSeeSummary,
    queryFn: async () => {
      const { data, error } = await getSupabase().rpc("rpc_school_attendance_summary", {
        p_start_date: trendStart,
        p_end_date: today,
      });
      if (error) throw error;
      return unwrapRpc<{ rows: TrendRow[]; totals: Record<string, number> }>(data);
    },
  });

  const pendingRequestsQuery = useQuery({
    queryKey: ["dashboard-pending-requests"],
    enabled: canReviewRequests,
    queryFn: async () => {
      const { data, error } = await getSupabase().rpc("rpc_list_attendance_requests", {
        p_status: "pending",
        p_request_type: "all",
        p_limit: 1,
        p_offset: 0,
      });
      if (error) throw error;
      return unwrapRpc<{ total: number }>(data);
    },
  });

  const totals = summaryQuery.data?.totals ?? {};
  const totalRecords = Object.values(totals).reduce((sum, value) => sum + value, 0);

  const formula = formulaQuery.data ?? "hadir_plus_terlambat";
  const trendPoints = useMemo(
    () => buildTrendPoints(trendQuery.data?.rows ?? [], trendStart, today, formula),
    [trendQuery.data, trendStart, today, formula],
  );
  const trendSummary = useMemo(() => summarizeTrend(trendPoints), [trendPoints]);
  const hasTrendData = trendSummary.recordedDays > 0;

  if (master.roleLoading) {
    return (
      <section className="page-content dashboard-page" aria-busy="true">
        <div className="loading-block">Memuat ringkasan akun...</div>
      </section>
    );
  }

  if (role === "siswa") {
    return <Navigate to="/portal" replace />;
  }

  return (
    <section className="page-content dashboard-page">
      <header className="school-hero">
        <div className="school-hero-identity">
          <SchoolLogo branding={branding} size="lg" />
          <div className="school-hero-copy">
            <p className="school-hero-level">{formatLevel(branding.school_level)}</p>
            <h1>{branding.school_name}</h1>
            {branding.school_address ? (
              <p className="school-hero-address">{branding.school_address}</p>
            ) : null}
          </div>
        </div>
        <div className="school-hero-side">
          <span className="school-hero-app">
            <img src="/icon-presisi7.png" alt="" width={18} height={18} />
            Presisi7
          </span>
          <span className="school-hero-date">{dayFormatter.format(new Date())} WIB</span>
        </div>
      </header>

      <div className="dashboard-heading">
        <h2>Kehadiran hari ini</h2>
        <p className="muted">Ringkasan catatan kehadiran dan kesiapan data sekolah.</p>
      </div>

      {role === "petugas_piket" ? (
        <div className="panel empty-panel">
          <ScanLine size={26} aria-hidden="true" />
          <h2>Mulai dari halaman scanner</h2>
          <p className="muted">
            Pasangkan perangkat bila belum terpasang, lalu scan kartu QR siswa. Petugas piket hanya dapat mencatat
            kehadiran hari ini.
          </p>
          <Link className="button-outline" to="/scan">
            <ScanLine size={16} aria-hidden="true" /> Buka scanner
          </Link>
        </div>
      ) : (
        <div className="dashboard-grid">
          {canSeeSummary ? (
            <section className="panel dashboard-trend-panel" aria-labelledby="trend-title">
              <div className="panel-head">
                <div>
                  <h2 id="trend-title">Tren kehadiran {trendDays} hari terakhir</h2>
                  <p className="muted">
                    Persentase dihitung dari{" "}
                    {formula === "hadir_plus_terlambat" ? "hadir + terlambat" : "hadir saja"} dibagi
                    seluruh catatan pada hari itu.
                  </p>
                </div>
                <div className="trend-range" role="group" aria-label="Rentang tren kehadiran">
                  {[7, 14, 30].map((days) => (
                    <button
                      key={days}
                      type="button"
                      aria-pressed={trendDays === days}
                      onClick={() => setTrendDays(days)}
                    >
                      {days} hari
                    </button>
                  ))}
                </div>
              </div>

              {trendQuery.isLoading ? (
                <p className="loading-block">Memuat tren kehadiran...</p>
              ) : trendQuery.isError ? (
                <div className="inline-error" role="alert">
                  <p>Tren kehadiran gagal dimuat.</p>
                  <button type="button" className="button-quiet" onClick={() => void trendQuery.refetch()}>
                    Coba lagi
                  </button>
                </div>
              ) : !hasTrendData ? (
                <div className="empty-panel empty-panel-compact">
                  <CalendarDays size={24} aria-hidden="true" />
                  <h3>Belum ada catatan dalam {trendDays} hari terakhir</h3>
                  <p className="muted">
                    Tren akan terisi setelah scan QR atau input manual kehadiran dijalankan.
                  </p>
                </div>
              ) : (
                <>
                  <p className="trend-insight">
                    Rata-rata <strong>{formatPercent(trendSummary.averageRate)}</strong> dari{" "}
                    {trendSummary.recordedDays} hari tercatat
                    {trendSummary.alpa > 0 ? (
                      <>
                        {" "}
                        dan <strong className="trend-insight-alpa">{trendSummary.alpa} alpa</strong>
                      </>
                    ) : null}
                    .
                  </p>
                  <Suspense
                    fallback={<div className="trend-chart trend-chart-loading">Memuat grafik...</div>}
                  >
                    <TrendChart
                      points={trendPoints}
                      label={`Grafik persentase kehadiran ${trendDays} hari terakhir, ${trendSummary.recordedDays} hari memiliki catatan.`}
                    />
                  </Suspense>
                </>
              )}
            </section>
          ) : null}

          <section className="panel" aria-labelledby="summary-title">
            <div className="panel-head">
              <div>
                <h2 id="summary-title">Rekap status</h2>
                <p className="muted">Jumlah catatan kehadiran per status pada tanggal ini.</p>
              </div>
            </div>
            {summaryQuery.isLoading ? (
              <p className="loading-block">Memuat rekap kehadiran...</p>
            ) : summaryQuery.isError ? (
              <div className="inline-error" role="alert">
                <p>Rekap kehadiran gagal dimuat.</p>
                <button type="button" className="button-quiet" onClick={() => void summaryQuery.refetch()}>
                  Coba lagi
                </button>
              </div>
            ) : totalRecords === 0 ? (
              <div className="empty-panel empty-panel-compact">
                <CalendarDays size={24} aria-hidden="true" />
                <h3>Belum ada catatan kehadiran</h3>
                <p className="muted">
                  Rekap akan terisi setelah scan QR atau input manual dijalankan.
                </p>
              </div>
            ) : (
              <dl className="status-summary">
                {Object.entries(totals).map(([status, count]) => (
                  <div key={status} className={`status-card status-card-${status}`}>
                    <dt>{statusLabels[status] ?? status}</dt>
                    <dd>{count}</dd>
                  </div>
                ))}
              </dl>
            )}
          </section>

          {role === "admin" || role === "petugas_tu" ? (
            <section className="panel" aria-labelledby="readiness-title">
              <div className="panel-head">
                <div>
                  <h2 id="readiness-title">Kesiapan data</h2>
                  <p className="muted">Urutan minimum sebelum scan QR dapat dipakai.</p>
                </div>
              </div>
              <ul className="readiness-list">
                <li>
                  {master.activeYear ? <CheckCircle2 size={18} className="readiness-done" aria-hidden="true" /> : <Circle size={18} className="readiness-todo" aria-hidden="true" />}
                  <div>
                    <strong>Tahun ajaran aktif</strong>
                    <span>{master.activeYear ? master.activeYear.name : "Belum dibuat"}</span>
                  </div>
                </li>
                <li>
                  {master.classes.length > 0 ? <CheckCircle2 size={18} className="readiness-done" aria-hidden="true" /> : <Circle size={18} className="readiness-todo" aria-hidden="true" />}
                  <div>
                    <strong>Kelas</strong>
                    <span>{master.classes.length > 0 ? `${master.classes.length} kelas tersedia` : "Belum ada kelas"}</span>
                  </div>
                </li>
                <li>
                  {master.studentCount > 0 ? <CheckCircle2 size={18} className="readiness-done" aria-hidden="true" /> : <Circle size={18} className="readiness-todo" aria-hidden="true" />}
                  <div>
                    <strong>Siswa di kelas</strong>
                    <span>{master.studentCount > 0 ? `${master.studentCount} siswa terdaftar` : "Belum ada siswa"}</span>
                  </div>
                </li>
              </ul>
              <Link className="button-outline" to="/kelas">
                <Users size={16} aria-hidden="true" /> Kelola kelas dan siswa
              </Link>
            </section>
          ) : null}

          {role === "admin" || role === "petugas_tu" ? (
            <SchedulerHealthPanel enabled />
          ) : null}

          {canReviewRequests ? (
            <section className="panel" aria-labelledby="requests-title">
              <div className="panel-head">
                <div>
                  <h2 id="requests-title">Pengajuan izin/sakit</h2>
                  <p className="muted">Pengajuan yang menunggu keputusan admin/TU.</p>
                </div>
                {pendingRequestsQuery.data && pendingRequestsQuery.data.total > 0 ? (
                  <span className="count-chip count-chip-active">
                    {pendingRequestsQuery.data.total}
                  </span>
                ) : null}
              </div>
              {pendingRequestsQuery.isLoading ? (
                <p className="loading-block">Memuat pengajuan...</p>
              ) : pendingRequestsQuery.isError ? (
                <div className="inline-error" role="alert">
                  <p>Pengajuan gagal dimuat.</p>
                  <button type="button" className="button-quiet" onClick={() => void pendingRequestsQuery.refetch()}>
                    Coba lagi
                  </button>
                </div>
              ) : (
                <p className="muted">
                  {pendingRequestsQuery.data?.total
                    ? `${pendingRequestsQuery.data.total} pengajuan menunggu review.`
                    : "Tidak ada pengajuan yang menunggu review."}
                </p>
              )}
              <Link className="button-outline" to="/pengajuan">
                <ClipboardList size={16} aria-hidden="true" /> Buka pengajuan
              </Link>
            </section>
          ) : null}
        </div>
      )}

      {master.roleError ? (
        <p className="alert-error" role="alert">
          <AlertTriangle size={16} aria-hidden="true" /> Role akun gagal dimuat.
        </p>
      ) : null}
    </section>
  );
}
