import { useState } from "react";
import { BarChart3, CalendarCheck2, CalendarRange, ShieldAlert } from "lucide-react";
import {
  useMyRole,
  useReportClasses,
  useReportSignature,
  useSchoolFormula,
} from "./queries";
import { RangeReport } from "./range-report";
import { DailyReport } from "./daily-report";
import { MonthlyReport } from "./monthly-report";
import { EMPTY_REPORT_SIGNATURE } from "./signature";

type ReportTab = "harian" | "bulanan" | "rentang";

const tabs: { value: ReportTab; label: string; icon: typeof CalendarCheck2 }[] = [
  { value: "harian", label: "Harian", icon: CalendarCheck2 },
  { value: "bulanan", label: "Bulanan", icon: CalendarRange },
  { value: "rentang", label: "Rentang tanggal", icon: BarChart3 },
];

export function ReportsPage() {
  const roleQuery = useMyRole();
  const role = roleQuery.data ?? null;
  const isAllowed =
    role === "admin" ||
    role === "petugas_tu" ||
    role === "kepala_sekolah" ||
    role === "wali_kelas";

  const [tab, setTab] = useState<ReportTab>("harian");

  const classesQuery = useReportClasses(isAllowed);
  const formulaQuery = useSchoolFormula(isAllowed);
  const signatureQuery = useReportSignature(isAllowed);

  const classes = classesQuery.data ?? [];
  const formula = formulaQuery.data ?? "hadir_plus_terlambat";
  const signature = signatureQuery.data ?? EMPTY_REPORT_SIGNATURE;

  if (roleQuery.isLoading) {
    return (
      <section className="page-content reports-page" aria-busy="true">
        <div className="loading-block">Memuat hak akses...</div>
      </section>
    );
  }

  if (!isAllowed || role === null) {
    return (
      <section className="page-content reports-page">
        <header className="page-heading">
          <div>
            <p className="eyebrow">LAPORAN</p>
            <h1>Rekap kehadiran</h1>
          </div>
        </header>
        <div className="panel empty-panel">
          <ShieldAlert size={26} aria-hidden="true" />
          <h2>Laporan tidak tersedia untuk role Anda</h2>
          <p className="muted">
            Rekap kehadiran dapat dibuka oleh Admin, Staff TU, dan Guru/Wali Kelas. Portal siswa
            akan menampilkan riwayat pribadi pada fase berikutnya.
          </p>
        </div>
      </section>
    );
  }

  return (
    <section className="page-content reports-page">
      <header className="page-heading">
        <div>
          <p className="eyebrow">LAPORAN</p>
          <h1>Rekap kehadiran</h1>
          <p className="muted">
            Laporan harian, matriks bulanan, dan rekap rentang tanggal. Wali kelas hanya melihat kelas binaannya.
          </p>
        </div>
      </header>

      <div className="report-tabbar" role="tablist" aria-label="Jenis laporan">
        {tabs.map((item) => {
          const Icon = item.icon;
          return (
            <button
              key={item.value}
              type="button"
              role="tab"
              aria-selected={tab === item.value}
              className={tab === item.value ? "report-tab active" : "report-tab"}
              onClick={() => setTab(item.value)}
            >
              <Icon size={15} aria-hidden="true" /> {item.label}
            </button>
          );
        })}
      </div>

      {classesQuery.isLoading ? (
        <div className="panel loading-block">Memuat daftar kelas...</div>
      ) : tab === "harian" ? (
        <DailyReport classes={classes} role={role} signature={signature} />
      ) : tab === "bulanan" ? (
        <MonthlyReport classes={classes} formula={formula} signature={signature} />
      ) : (
        <RangeReport
          classes={classes}
          formula={formula}
          signature={signature}
          isAdmin={role === "admin"}
        />
      )}
    </section>
  );
}
