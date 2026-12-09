import { useEffect, useState } from "react";
import { NavLink, Outlet, useLocation } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import {
  CalendarClock,
  CalendarDays,
  LayoutDashboard,
  LogOut,
  Menu,
  MonitorSmartphone,
  QrCode,
  ScanLine,
  Users,
  X,
} from "lucide-react";
import { useAuth } from "../../app/auth-provider";
import { getSupabase } from "../../lib/supabase";
import type { AppRole } from "../../features/master-data/queries";

const roleLabels: Record<AppRole, string> = {
  admin: "Administrator",
  kepala_sekolah: "Kepala sekolah",
  petugas_tu: "Petugas TU",
  petugas_piket: "Petugas piket",
  wali_kelas: "Wali kelas",
  siswa: "Siswa",
};

const navItems = [
  { to: "/dashboard", label: "Dashboard", icon: LayoutDashboard },
  { to: "/scan", label: "Scanner", icon: ScanLine },
  { to: "/data-master", label: "Data master", icon: Users },
  { to: "/jadwal", label: "Jadwal", icon: CalendarClock },
  { to: "/kalender", label: "Kalender", icon: CalendarDays },
  { to: "/qr", label: "QR siswa", icon: QrCode },
  { to: "/perangkat", label: "Perangkat", icon: MonitorSmartphone },
];

const breadcrumbLabels: Record<string, string> = {
  "/dashboard": "Dashboard",
  "/scan": "Scanner",
  "/data-master": "Data master",
  "/jadwal": "Jadwal",
  "/kalender": "Kalender",
  "/qr": "QR siswa",
  "/perangkat": "Perangkat",
};

type Me = {
  fullName: string | null;
  role: AppRole | null;
};

export function AppShell() {
  const { user, signOut } = useAuth();
  const location = useLocation();
  const [navOpen, setNavOpen] = useState(false);

  const { data: me } = useQuery({
    queryKey: ["me", user?.id ?? "anonymous"],
    enabled: Boolean(user),
    queryFn: async (): Promise<Me> => {
      const client = getSupabase();
      const [profileResult, roleResult] = await Promise.all([
        client.from("profiles").select("id,full_name").eq("id", user?.id ?? "").maybeSingle(),
        client.rpc("get_my_role"),
      ]);
      if (profileResult.error) throw profileResult.error;
      if (roleResult.error) throw roleResult.error;
      return {
        fullName: profileResult.data?.full_name ?? null,
        role: (roleResult.data ?? null) as AppRole | null,
      };
    },
  });

  useEffect(() => {
    setNavOpen(false);
  }, [location.pathname]);

  useEffect(() => {
    if (!navOpen) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setNavOpen(false);
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [navOpen]);

  const handleSignOut = async () => {
    try {
      await signOut();
    } catch (error) {
      console.error("Gagal keluar:", error);
    }
  };

  const displayName = me?.fullName ?? user?.email ?? "Pengguna";
  const initial = displayName.trim().charAt(0).toUpperCase() || "P";
  const roleLabel = me?.role ? roleLabels[me.role] : "Memuat role";
  const currentLabel = breadcrumbLabels[location.pathname] ?? "Workspace";

  return (
    <div className="app-shell">
      {navOpen ? (
        <button
          type="button"
          className="nav-backdrop"
          aria-label="Tutup menu navigasi"
          onClick={() => setNavOpen(false)}
        />
      ) : null}

      <aside
        id="primary-navigation"
        className={navOpen ? "nav-rail open" : "nav-rail"}
        aria-label="Navigasi utama"
      >
        <div className="rail-top">
          <div className="brand-mark nav-brand"><img src="/icon-presisi7.png" alt="Presisi7" /></div>
          <button
            type="button"
            className="rail-close"
            aria-label="Tutup menu"
            onClick={() => setNavOpen(false)}
          >
            <X size={19} aria-hidden="true" />
          </button>
        </div>
        <nav className="rail-nav">
          {navItems.map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.to}
                to={item.to}
                className={({ isActive }) => (isActive ? "rail-link active" : "rail-link")}
              >
                <Icon size={20} aria-hidden="true" />
                <span>{item.label}</span>
              </NavLink>
            );
          })}
        </nav>
      </aside>

      <div className="workspace">
        <header className="topbar">
          <div className="topbar-left">
            <button
              type="button"
              className="icon-button mobile-menu"
              aria-label="Buka menu navigasi"
              aria-expanded={navOpen}
              aria-controls="primary-navigation"
              onClick={() => setNavOpen(true)}
            >
              <Menu size={19} aria-hidden="true" />
            </button>
            <span className="breadcrumb">
              Workspace <b>/</b> <strong>{currentLabel}</strong>
            </span>
          </div>
          <div className="topbar-actions">
            <span className="environment-pill"><i aria-hidden="true" /> Development</span>
            <div className="profile-chip">
              <div className="avatar" aria-hidden="true">{initial}</div>
              <div className="profile-meta">
                <strong>{displayName}</strong>
                <span>{roleLabel}</span>
              </div>
            </div>
            <button
              type="button"
              className="icon-button"
              onClick={() => void handleSignOut()}
              aria-label="Keluar dari akun"
            >
              <LogOut size={18} aria-hidden="true" />
            </button>
          </div>
        </header>
        <main className="main-workspace"><Outlet /></main>
      </div>
    </div>
  );
}
