import { useEffect, useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, Building2, Clock3, LockKeyhole, ShieldCheck } from "lucide-react";
import { getSupabase } from "../../lib/supabase";
import { unwrapRpc } from "../../lib/rpc";
import { newUuid } from "../../lib/uuid";
import { useSchoolSettings } from "./queries";

const SCHOOL_LEVELS = ["SD", "SMP", "SMA", "SMK", "MI", "MTS", "MA"];

const levelLabels: Record<string, string> = {
  SD: "SD",
  SMP: "SMP",
  SMA: "SMA",
  SMK: "SMK",
  MI: "MI",
  MTS: "MTs",
  MA: "MA",
};

const updatedFormatter = new Intl.DateTimeFormat("id-ID", {
  day: "numeric",
  month: "long",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  timeZone: "Asia/Jakarta",
});

export function SettingsPage() {
  const queryClient = useQueryClient();
  const roleQuery = useQuery({
    queryKey: ["my-role"],
    queryFn: async () => {
      const { data, error } = await getSupabase().rpc("get_my_role");
      if (error) throw error;
      return (data ?? null) as string | null;
    },
  });
  const isAdmin = roleQuery.data === "admin";
  const settingsQuery = useSchoolSettings(isAdmin);

  const [schoolName, setSchoolName] = useState("");
  const [schoolLevel, setSchoolLevel] = useState("SMA");
  const [cutoff, setCutoff] = useState("08:30");
  const [formula, setFormula] = useState("hadir_plus_terlambat");
  const [requireCheckout, setRequireCheckout] = useState(true);
  const [allowStudentRequest, setAllowStudentRequest] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    if (!settingsQuery.data) return;
    const settings = settingsQuery.data;
    setSchoolName(settings.school_name);
    setSchoolLevel(settings.school_level);
    setCutoff(settings.default_alpa_cutoff_time.slice(0, 5));
    setFormula(settings.attendance_formula);
    setRequireCheckout(settings.require_checkout_scan);
    setAllowStudentRequest(settings.allow_student_leave_request);
  }, [settingsQuery.data]);

  const saveMutation = useMutation({
    mutationFn: async () => {
      const { data, error: rpcError } = await getSupabase().rpc("rpc_update_school_settings", {
        p_school_name: schoolName.trim(),
        p_school_level: schoolLevel,
        p_default_alpa_cutoff_time: cutoff,
        p_require_checkout_scan: requireCheckout,
        p_allow_student_leave_request: allowStudentRequest,
        p_attendance_formula: formula,
        p_idempotency_key: newUuid(),
      });
      if (rpcError) throw rpcError;
      return unwrapRpc<{ policy_version: number }>(data);
    },
    onSuccess: async (result) => {
      setError(null);
      setNotice(`Pengaturan sekolah disimpan. Kebijakan aktif versi ${result.policy_version}.`);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["school-settings"] }),
        queryClient.invalidateQueries({ queryKey: ["school-settings-formula"] }),
        queryClient.invalidateQueries({ queryKey: ["dashboard-summary"] }),
        queryClient.invalidateQueries({ queryKey: ["dashboard-trend"] }),
      ]);
    },
    onError: (saveError) => {
      setNotice(null);
      setError(saveError instanceof Error ? saveError.message : "Pengaturan gagal disimpan.");
    },
  });

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    setNotice(null);

    if (schoolName.trim().length < 2 || schoolName.trim().length > 120) {
      setError("Nama sekolah harus 2-120 karakter.");
      return;
    }
    if (!cutoff) {
      setError("Jam cutoff alpa wajib diisi.");
      return;
    }
    saveMutation.mutate();
  };

  if (roleQuery.isLoading) {
    return (
      <section className="page-content settings-page" aria-busy="true">
        <div className="loading-block">Memeriksa akses pengaturan...</div>
      </section>
    );
  }

  if (roleQuery.isError) {
    return (
      <section className="page-content settings-page">
        <div className="panel error-panel" role="alert">
          <AlertTriangle size={22} aria-hidden="true" />
          <div>
            <h1>Akses pengaturan gagal diperiksa</h1>
            <p>Muat ulang halaman atau hubungi administrator sistem.</p>
          </div>
        </div>
      </section>
    );
  }

  if (!isAdmin) {
    return (
      <section className="page-content settings-page">
        <header className="page-heading">
          <div>
            <p className="eyebrow">PENGATURAN</p>
            <h1>Pengaturan sekolah</h1>
          </div>
        </header>
        <div className="panel empty-panel">
          <LockKeyhole size={26} aria-hidden="true" />
          <h2>Halaman ini hanya untuk Admin</h2>
          <p className="muted">
            Pengaturan sekolah memengaruhi dashboard, laporan, portal siswa, dan job alpa. Hubungi Admin sekolah
            bila ada perubahan yang diperlukan.
          </p>
        </div>
      </section>
    );
  }

  if (settingsQuery.isLoading) {
    return (
      <section className="page-content settings-page" aria-busy="true">
        <div className="loading-block">Memuat pengaturan sekolah...</div>
      </section>
    );
  }

  if (settingsQuery.isError || !settingsQuery.data) {
    return (
      <section className="page-content settings-page">
        <div className="panel error-panel" role="alert">
          <AlertTriangle size={22} aria-hidden="true" />
          <div>
            <h1>Pengaturan gagal dimuat</h1>
            <p>Baris pengaturan sekolah belum tersedia atau tidak dapat dibaca.</p>
            <button type="button" className="button-quiet" onClick={() => void settingsQuery.refetch()}>
              Coba lagi
            </button>
          </div>
        </div>
      </section>
    );
  }

  const settings = settingsQuery.data;

  return (
    <section className="page-content settings-page">
      <header className="page-heading">
        <div>
          <p className="eyebrow">PENGATURAN</p>
          <h1>Pengaturan sekolah</h1>
          <p className="muted">
            Atur identitas sekolah dan kebijakan kehadiran. Perubahan langsung dipakai dashboard, laporan, portal,
            dan job alpa.
          </p>
        </div>
      </header>

      {notice ? (
        <p className="alert-success" role="status">
          <ShieldCheck size={16} aria-hidden="true" /> {notice}
        </p>
      ) : null}
      {error ? <p className="alert-error" role="alert">{error}</p> : null}

      <form className="settings-form" onSubmit={handleSubmit}>
        <section className="panel" aria-labelledby="settings-identity-title">
          <div className="panel-head">
            <div>
              <h2 id="settings-identity-title">
                <Building2 size={16} aria-hidden="true" /> Identitas sekolah
              </h2>
              <p className="muted">Nama dan jenjang dipakai pada judul laporan serta tampilan aplikasi.</p>
            </div>
          </div>

          <div className="form-grid">
            <div className="form-field form-field-full">
              <label className="field-label" htmlFor="settings-school-name">Nama sekolah</label>
              <input
                id="settings-school-name"
                value={schoolName}
                onChange={(event) => setSchoolName(event.target.value)}
                maxLength={120}
                disabled={saveMutation.isPending}
              />
            </div>
            <div className="form-field">
              <label className="field-label" htmlFor="settings-school-level">Jenjang</label>
              <select
                id="settings-school-level"
                value={schoolLevel}
                onChange={(event) => setSchoolLevel(event.target.value)}
                disabled={saveMutation.isPending}
              >
                {SCHOOL_LEVELS.map((level) => (
                  <option key={level} value={level}>{levelLabels[level] ?? level}</option>
                ))}
              </select>
            </div>
          </div>
        </section>

        <section className="panel" aria-labelledby="settings-attendance-title">
          <div className="panel-head">
            <div>
              <h2 id="settings-attendance-title">
                <Clock3 size={16} aria-hidden="true" /> Kebijakan kehadiran
              </h2>
              <p className="muted">Nilai ini dipakai scanner, laporan, portal siswa, dan perhitungan alpa.</p>
            </div>
          </div>

          <div className="form-grid">
            <div className="form-field form-field-full">
              <label className="field-label" htmlFor="settings-formula">Formula tingkat kehadiran</label>
              <select
                id="settings-formula"
                value={formula}
                onChange={(event) => setFormula(event.target.value)}
                disabled={saveMutation.isPending}
              >
                <option value="hadir_plus_terlambat">Hadir + terlambat dihitung hadir</option>
                <option value="hadir_only">Hanya hadir yang dihitung hadir</option>
              </select>
              <span className="field-hint">
                Formula menentukan persentase kehadiran di dashboard, laporan, dan portal siswa.
              </span>
            </div>

            <div className="form-field">
              <label className="field-label" htmlFor="settings-cutoff">Cutoff alpa cadangan</label>
              <input
                id="settings-cutoff"
                type="time"
                value={cutoff}
                onChange={(event) => setCutoff(event.target.value)}
                disabled={saveMutation.isPending}
              />
              <span className="field-hint">
                Dipakai hanya jika scan pulang tidak diwajibkan atau jadwal tidak punya jam pulang.
                Jika scan pulang aktif, job alpa mengikuti batas pulang jadwal.
              </span>
            </div>

            <div className="form-field form-field-full settings-checks">
              <label className="form-check" htmlFor="settings-require-checkout">
                <input
                  id="settings-require-checkout"
                  type="checkbox"
                  checked={requireCheckout}
                  onChange={(event) => setRequireCheckout(event.target.checked)}
                  disabled={saveMutation.isPending}
                />
                Wajib scan pulang
              </label>
              <label className="form-check" htmlFor="settings-student-request">
                <input
                  id="settings-student-request"
                  type="checkbox"
                  checked={allowStudentRequest}
                  onChange={(event) => setAllowStudentRequest(event.target.checked)}
                  disabled={saveMutation.isPending}
                />
                Izinkan siswa mengajukan izin/sakit mandiri
              </label>
            </div>
          </div>
        </section>

        <div className="panel settings-actions">
          <div>
            <strong>Kebijakan versi {settings.policy_version}</strong>
            <span className="muted">
              Terakhir diperbarui {updatedFormatter.format(new Date(settings.updated_at))} WIB
            </span>
          </div>
          <button type="submit" className="button-primary" disabled={saveMutation.isPending}>
            {saveMutation.isPending ? "Menyimpan..." : "Simpan pengaturan"}
          </button>
        </div>
      </form>
    </section>
  );
}
