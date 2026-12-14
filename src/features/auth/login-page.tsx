import { useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { BarChart3, GraduationCap, QrCode, ShieldCheck } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { supabase } from "../../lib/supabase";
import { resolveAuthEmail } from "../../lib/auth-alias";
import { useSchoolBranding } from "../../app/branding-provider";
import { formatLevel } from "../../lib/branding";
import { SchoolLogo } from "../../components/branding/school-logo";

const loginSchema = z.object({
  identity: z.string().trim().min(1, "Masukkan identitas akun."),
  password: z.string().min(1, "Masukkan kata sandi."),
});
type LoginValues = z.infer<typeof loginSchema>;

export function LoginPage() {
  const navigate = useNavigate();
  const { branding } = useSchoolBranding();
  const [serverError, setServerError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const { register, handleSubmit, formState: { errors } } = useForm<LoginValues>({
    resolver: zodResolver(loginSchema),
    defaultValues: { identity: "", password: "" },
  });

  const onSubmit = handleSubmit(async (values) => {
    setServerError(null);
    if (!supabase) {
      setServerError("Koneksi Supabase belum dikonfigurasi. Hubungi administrator sistem.");
      return;
    }
    setIsSubmitting(true);
    try {
      const authEmail = await resolveAuthEmail(values.identity);
      const { error } = await supabase.auth.signInWithPassword({
        email: authEmail,
        password: values.password,
      });
      if (error) setServerError("Identitas atau kata sandi tidak valid.");
      else {
        const { data: role } = await supabase.rpc("get_my_role");
        navigate(role === "siswa" ? "/portal" : "/dashboard", { replace: true });
      }
    } catch {
      setServerError("Tidak dapat menghubungi layanan autentikasi. Coba kembali.");
    } finally {
      setIsSubmitting(false);
    }
  });

  return (
    <main className="auth-page">
      <aside className="auth-brand-panel">
        <div className="auth-app-mark">
          <img src="/icon-presisi7.png" alt="" width={34} height={34} />
          <div>
            <strong>Presisi7</strong>
            <span>Sistem Presensi Siswa</span>
          </div>
        </div>

        <div className="auth-brand-main">
          <SchoolLogo branding={branding} size="xl" />
          <p className="auth-brand-level">{formatLevel(branding.school_level)}</p>
          <p className="auth-brand-name">{branding.school_name}</p>
          {branding.school_address ? (
            <p className="auth-brand-address">{branding.school_address}</p>
          ) : null}

          <ul className="auth-facts">
            <li>
              <QrCode size={18} aria-hidden="true" />
              <span>Scan QR untuk mencatat kehadiran masuk dan pulang.</span>
            </li>
            <li>
              <BarChart3 size={18} aria-hidden="true" />
              <span>Rekap harian, bulanan, dan laporan siap diunduh.</span>
            </li>
            <li>
              <GraduationCap size={18} aria-hidden="true" />
              <span>Portal siswa untuk riwayat kehadiran dan pengajuan izin.</span>
            </li>
          </ul>
        </div>

        <p className="auth-brand-foot">Satu sistem untuk presensi dan data kehadiran sekolah.</p>
      </aside>

      <section className="auth-main">
        <div className="auth-card">
          <div className="auth-school-head">
            <SchoolLogo branding={branding} size="lg" />
            <div>
              <h1>{branding.school_name}</h1>
              <p>
                {formatLevel(branding.school_level)}
                {branding.school_address ? ` · ${branding.school_address}` : ""}
              </p>
            </div>
          </div>

          <div className="auth-heading">
            <h2>Masuk ke akun</h2>
            <p className="muted">Gunakan email untuk akun master, atau NIS untuk akun siswa.</p>
          </div>

          <form onSubmit={(event) => void onSubmit(event)} className="form-stack">
            <label className="field-label" htmlFor="identity">Email atau NIS</label>
            <input
              id="identity"
              autoComplete="username"
              autoFocus
              placeholder="Email master atau NIS siswa"
              {...register("identity")}
              aria-invalid={Boolean(errors.identity)}
            />
            {errors.identity && <span className="field-error">{errors.identity.message}</span>}
            <label className="field-label" htmlFor="password">Kata sandi</label>
            <input
              id="password"
              type="password"
              autoComplete="current-password"
              placeholder="Masukkan kata sandi"
              {...register("password")}
              aria-invalid={Boolean(errors.password)}
            />
            {errors.password && <span className="field-error">{errors.password.message}</span>}
            {serverError && <p className="alert-error" role="alert">{serverError}</p>}
            <button className="button-primary" type="submit" disabled={isSubmitting}>
              {isSubmitting ? "Memverifikasi..." : "Masuk"}
            </button>
          </form>

          <div className="auth-security">
            <ShieldCheck size={17} aria-hidden="true" />
            <span>Akses dibatasi sesuai peran akun.</span>
          </div>

          <p className="auth-footnote">Mengalami kendala akses? Hubungi administrator sekolah.</p>

          <div className="auth-app-foot">
            <img src="/icon-presisi7.png" alt="" width={20} height={20} />
            <span>Didukung Presisi7</span>
          </div>
        </div>
      </section>
    </main>
  );
}
