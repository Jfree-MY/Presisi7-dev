import { useQuery } from "@tanstack/react-query";
import { Navigate } from "react-router-dom";
import { AlertTriangle, Mail, ShieldCheck, UserRound } from "lucide-react";
import { useAuth } from "../../app/auth-provider";
import { getSupabase } from "../../lib/supabase";
import { PasswordChangePanel } from "../portal/password-change-panel";

type AppRole =
  | "admin"
  | "kepala_sekolah"
  | "petugas_tu"
  | "petugas_piket"
  | "wali_kelas"
  | "siswa";

const roleLabels: Record<AppRole, string> = {
  admin: "Admin / Kepala Sekolah",
  kepala_sekolah: "Admin / Kepala Sekolah",
  petugas_tu: "Staff TU",
  petugas_piket: "Staff TU",
  wali_kelas: "Guru / Wali Kelas",
  siswa: "Siswa",
};

export function AccountSelfPage() {
  const { user } = useAuth();

  const roleQuery = useQuery({
    queryKey: ["my-role"],
    queryFn: async (): Promise<AppRole | null> => {
      const { data, error } = await getSupabase().rpc("get_my_role");
      if (error) throw error;
      return (data ?? null) as AppRole | null;
    },
  });

  const profileQuery = useQuery({
    queryKey: ["account-self", user?.id ?? "anonymous"],
    enabled: Boolean(user),
    queryFn: async () => {
      const { data, error } = await getSupabase()
        .from("profiles")
        .select("full_name,is_active")
        .eq("id", user?.id ?? "")
        .maybeSingle();
      if (error) throw error;
      return data;
    },
  });

  if (roleQuery.isLoading || profileQuery.isLoading) {
    return (
      <section className="page-content account-self-page" aria-busy="true">
        <div className="loading-block">Memuat profil akun...</div>
      </section>
    );
  }

  if (roleQuery.isError || profileQuery.isError) {
    return (
      <section className="page-content account-self-page">
        <div className="panel error-panel" role="alert">
          <AlertTriangle size={22} aria-hidden="true" />
          <div>
            <h1>Profil gagal dimuat</h1>
            <p>Muat ulang halaman atau hubungi administrator sistem.</p>
          </div>
        </div>
      </section>
    );
  }

  if (roleQuery.data === "siswa") {
    return <Navigate to="/portal" replace />;
  }

  const role = roleQuery.data;
  const profile = profileQuery.data;
  const fullName = profile?.full_name ?? "Pengguna";
  const roleLabel = role ? roleLabels[role] : "Role tidak diketahui";
  const isActive = profile?.is_active ?? false;

  return (
    <section className="page-content account-self-page">
      <header className="page-heading">
        <div>
          <p className="eyebrow">AKUN SAYA</p>
          <h1>Profil dan keamanan</h1>
          <p className="muted">
            Periksa identitas akun dan ubah kata sandi Anda sendiri tanpa menunggu admin.
          </p>
        </div>
      </header>

      <section className="panel account-self-profile" aria-labelledby="account-self-profile-title">
        <div className="panel-head">
          <div>
            <h2 id="account-self-profile-title">
              <UserRound size={16} aria-hidden="true" /> Identitas akun
            </h2>
            <p className="muted">Data ini dipakai untuk login dan penanda aktivitas di audit.</p>
          </div>
          <span className={isActive ? "status-pill status-active" : "status-pill status-inactive"}>
            {isActive ? "Aktif" : "Nonaktif"}
          </span>
        </div>

        <dl className="account-self-details">
          <div>
            <dt>Nama lengkap</dt>
            <dd>{fullName}</dd>
          </div>
          <div>
            <dt>Role</dt>
            <dd>{roleLabel}</dd>
          </div>
          <div>
            <dt>Email login</dt>
            <dd>
              <Mail size={14} aria-hidden="true" /> {user?.email ?? "-"}
            </dd>
          </div>
        </dl>

        <p className="hint-block">
          <ShieldCheck size={15} aria-hidden="true" /> Lupa kata sandi? Admin sekolah tetap dapat mereset kata sandi
          akun Guru/Wali Kelas dan Staff TU dari halaman Akun.
        </p>
      </section>

      <PasswordChangePanel />
    </section>
  );
}
