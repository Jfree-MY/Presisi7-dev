import { useEffect, useRef, useState, Suspense } from "react";
import { NavLink, Navigate, Outlet, useLocation } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import {
  BarChart3,
  CalendarClock,
  CalendarDays,
  CalendarRange,
  ClipboardCheck,
  GraduationCap,
  History,
  KeyRound,
  LayoutDashboard,
  LogOut,
  Menu,
  MonitorSmartphone,
  QrCode,
  ScanLine,
  Settings,
  UserRound,
  X,
} from "lucide-react";
import { useAuth } from "../../app/auth-provider";
import { getSupabase } from "../../lib/supabase";
import type { AppRole } from "../../features/master-data/queries";
import { NotificationBell } from "../../features/notifications/notification-bell";
import { PageFallback } from "./page-fallback";

const roleLabels: Record<AppRole, string> = {
  admin: "Admin",
  kepala_sekolah: "Admin",
  petugas_tu: "Staff TU",
  petugas_piket: "Staff TU",
  wali_kelas: "Guru / Wali Kelas",
  siswa: "Siswa",
};

type NavItem = {
  to: string;
  label: string;
  icon: typeof LayoutDashboard;
  roles: AppRole[];
};

const allStaff: AppRole[] = ["admin", "kepala_sekolah", "petugas_tu", "petugas_piket"];

const navItems: NavItem[] = [
  { to: "/dashboard", label: "Dashboard", icon: LayoutDashboard, roles: [...allStaff, "wali_kelas"] },
  { to: "/portal", label: "Portal saya", icon: GraduationCap, roles: ["siswa"] },
  { to: "/akun", label: "Akun", icon: KeyRound, roles: ["admin"] },
  {
    to: "/akun-saya",
    label: "Akun saya",
    icon: UserRound,
    roles: ["admin", "kepala_sekolah", "petugas_tu", "petugas_piket", "wali_kelas"],
  },
  { to: "/scan", label: "Scanner", icon: ScanLine, roles: ["admin", "petugas_tu", "petugas_piket"] },
  { to: "/pengajuan", label: "Pengajuan", icon: ClipboardCheck, roles: ["admin", "petugas_tu", "wali_kelas", "siswa"] },
  { to: "/tahun-ajaran", label: "Tahun ajaran", icon: CalendarRange, roles: ["admin", "petugas_tu"] },
  { to: "/kelas", label: "Kelas", icon: GraduationCap, roles: ["admin", "petugas_tu"] },
  { to: "/jadwal", label: "Jadwal", icon: CalendarClock, roles: ["admin", "petugas_tu"] },
  { to: "/kalender", label: "Kalender", icon: CalendarDays, roles: ["admin", "petugas_tu"] },
  { to: "/qr", label: "QR siswa", icon: QrCode, roles: ["admin", "petugas_tu"] },
  { to: "/perangkat", label: "Perangkat", icon: MonitorSmartphone, roles: ["admin", "petugas_tu"] },
  { to: "/pengaturan", label: "Pengaturan", icon: Settings, roles: ["admin"] },
  { to: "/laporan", label: "Laporan", icon: BarChart3, roles: ["admin", "kepala_sekolah", "petugas_tu", "wali_kelas"] },
  { to: "/audit", label: "Audit", icon: History, roles: ["admin", "petugas_tu"] },
];

const breadcrumbLabels: Record<string, string> = {
  "/dashboard": "Dashboard",
  "/portal": "Portal saya",
  "/akun": "Akun",
  "/akun-saya": "Akun saya",
  "/ganti-password": "Ganti kata sandi",
  "/scan": "Scanner",
  "/pengajuan": "Pengajuan",
  "/tahun-ajaran": "Tahun ajaran",
  "/kelas": "Kelas",
  "/jadwal": "Jadwal",
  "/kalender": "Kalender",
  "/qr": "QR siswa",
  "/perangkat": "Perangkat",
  "/pengaturan": "Pengaturan",
  "/laporan": "Laporan",
  "/audit": "Audit",
};

type Me = {
  fullName: string | null;
  role: AppRole | null;
  mustChangePassword: boolean;
};

export function AppShell() {
  const { user, signOut } = useAuth();
  const location = useLocation();
  const [navOpen, setNavOpen] = useState(false);
  const navRef = useRef<HTMLElement | null>(null);
  const isProduction = import.meta.env.PROD;

  const { data: me } = useQuery({
    queryKey: ["me", user?.id ?? "anonymous"],
    enabled: Boolean(user),
    queryFn: async (): Promise<Me> => {
      const client = getSupabase();
      const [profileResult, roleResult] = await Promise.all([
        client
          .from("profiles")
          .select("id,full_name,must_change_password")
          .eq("id", user?.id ?? "")
          .maybeSingle(),
        client.rpc("get_my_role"),
      ]);
      if (profileResult.error) throw profileResult.error;
      if (roleResult.error) throw roleResult.error;
      return {
        fullName: profileResult.data?.full_name ?? null,
        role: (roleResult.data ?? null) as AppRole | null,
        mustChangePassword: profileResult.data?.must_change_password ?? false,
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

  useEffect(() => {
    const rail = navRef.current;
    const active = rail?.querySelector<HTMLElement>(".rail-link.active");
    if (!rail || !active) return;
    const top = active.offsetTop;
    const bottom = top + active.offsetHeight;
    if (top < rail.scrollTop) {
      rail.scrollTop = top - 12;
    } else if (bottom > rail.scrollTop + rail.clientHeight) {
      rail.scrollTop = bottom - rail.clientHeight + 12;
    }
  }, [location.pathname]);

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
  const currentLabel = breadcrumbLabels[location.pathname] ?? "Beranda";
  const visibleNav = me?.role
    ? navItems.filter((item) => item.roles.includes(me.role as AppRole))
    : navItems.filter((item) => item.to === "/dashboard");

  if (me?.mustChangePassword && location.pathname !== "/ganti-password") {
    return <Navigate to="/ganti-password" replace />;
  }

  return (
    <div className="app-shell">
      <a className="skip-link" href="#main-content">Lewati ke konten utama</a>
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
        ref={navRef}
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
          {visibleNav.map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.to}
                to={item.to}
                end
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
              Presisi7 <b>/</b> <strong>{currentLabel}</strong>
            </span>
          </div>
          <div className="topbar-actions">
            <span className={`environment-pill${isProduction ? " environment-pill-live" : ""}`}>
              <i aria-hidden="true" /> {isProduction ? "Produksi" : "Mode uji"}
            </span>
            <NotificationBell />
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
        <main className="main-workspace" id="main-content" tabIndex={-1}>
          <Suspense fallback={<PageFallback />}>
            <Outlet />
          </Suspense>
        </main>
      </div>
    </div>
  );
}
