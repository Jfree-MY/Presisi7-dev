import { useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { ArrowRight, ShieldCheck } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { supabase } from "../../lib/supabase";
import { resolveAuthEmail } from "../../lib/auth-alias";

const loginSchema = z.object({
  identity: z.string().trim().min(1, "Masukkan identitas akun."),
  password: z.string().min(1, "Masukkan kata sandi."),
});
type LoginValues = z.infer<typeof loginSchema>;

export function LoginPage() {
  const navigate = useNavigate();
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
      <section className="auth-card">
        <div className="brand-lockup"><div className="brand-mark"><img src="/icon-presisi7.png" alt="Presisi7" /></div><div><strong>Presisi7</strong><span>Sistem Presensi Siswa</span></div></div>
        <div className="auth-heading"><p className="eyebrow">SELAMAT DATANG</p><h1>Masuk ke akun Anda</h1><p className="muted">Gunakan email untuk akun master, atau NIS untuk akun siswa.</p></div>
        <form onSubmit={(event) => void onSubmit(event)} className="form-stack">
          <label className="field-label" htmlFor="identity">Email atau NIS</label>
          <input id="identity" autoComplete="username" autoFocus placeholder="Email master atau NIS siswa" {...register("identity")} aria-invalid={Boolean(errors.identity)} />
          {errors.identity && <span className="field-error">{errors.identity.message}</span>}
          <label className="field-label" htmlFor="password">Kata sandi</label>
          <input id="password" type="password" autoComplete="current-password" placeholder="Masukkan kata sandi" {...register("password")} aria-invalid={Boolean(errors.password)} />
          {errors.password && <span className="field-error">{errors.password.message}</span>}
          {serverError && <p className="alert-error" role="alert">{serverError}</p>}
          <button className="button-primary" type="submit" disabled={isSubmitting}>{isSubmitting ? "Memverifikasi..." : "Masuk"} <ArrowRight size={17} /></button>
        </form>
        <div className="auth-security"><ShieldCheck size={17} /><span>Akses dilindungi autentikasi terenkripsi.</span></div>
        <p className="auth-footnote">Mengalami kendala akses? Hubungi administrator sekolah.</p>
      </section>
      <div className="auth-side"><div className="side-orb orb-one" /><div className="side-orb orb-two" /><div className="side-content"><span className="side-kicker">PRESISI DALAM SETIAP KEHADIRAN</span><h2>Data kehadiran yang akurat. Operasional sekolah yang lebih terarah.</h2><p>Satu sistem terintegrasi untuk pencatatan, pemantauan, dan pelaporan kehadiran siswa.</p><div className="side-footer"><span className="side-dot" /> Sistem Informasi Kehadiran Siswa</div></div></div>
    </main>
  );
}