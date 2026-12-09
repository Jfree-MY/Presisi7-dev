import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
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
import { useMasterData } from "../master-data/queries";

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

  const totals = summaryQuery.data?.totals ?? {};
  const totalRecords = Object.values(totals).reduce((sum, value) => sum + value, 0);

  if (master.roleLoading) {
    return (
      <section className="page-content dashboard-page" aria-busy="true">
        <div className="loading-block">Memuat ringkasan akun...</div>
      </section>
    );
  }

  return (
    <section className="page-content dashboard-page">
      <header className="page-heading">
        <div>
          <p className="eyebrow">DASHBOARD</p>
          <h1>Kehadiran hari ini</h1>
          <p className="muted">{dayFormatter.format(new Date())} WIB</p>
        </div>
      </header>

      {role === "siswa" ? (
        <div className="panel empty-panel">
          <ClipboardList size={26} aria-hidden="true" />
          <h2>Portal siswa belum tersedia</h2>
          <p className="muted">
            Riwayat kehadiran dan pengajuan izin untuk siswa akan dibuka pada fase portal. Fitur ini belum aktif.
          </p>
        </div>
      ) : role === "petugas_piket" ? (
        <div className="panel empty-panel">
          <ScanLine size={26} aria-hidden="true" />
          <h2>Scanner belum tersedia</h2>
          <p className="muted">
            Halaman scan QR dan pemasangan perangkat sedang disiapkan. Fitur ini belum aktif.
          </p>
        </div>
      ) : (
        <div className="dashboard-grid">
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
                  <div key={status}>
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
              <Link className="button-outline" to="/data-master">
                <Users size={16} aria-hidden="true" /> Kelola data master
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
