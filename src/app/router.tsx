import { lazy, Suspense, type ReactNode } from "react";
import { createBrowserRouter, Navigate, Outlet } from "react-router-dom";
import { useAuth } from "./auth-provider";
import { AppShell } from "../components/layout/app-shell";
import { PageFallback } from "../components/layout/page-fallback";
import { RouteErrorPage } from "../components/layout/route-error";

const LoginPage = lazy(() =>
  import("../features/auth/login-page").then((module) => ({ default: module.LoginPage })),
);
const SetupPage = lazy(() =>
  import("../features/auth/setup-page").then((module) => ({ default: module.SetupPage })),
);
const DashboardPage = lazy(() =>
  import("../features/dashboard/dashboard-page").then((module) => ({ default: module.DashboardPage })),
);
const AccountsPage = lazy(() =>
  import("../features/accounts/accounts-page").then((module) => ({ default: module.AccountsPage })),
);
const AccountSelfPage = lazy(() =>
  import("../features/account-self/account-self-page").then((module) => ({
    default: module.AccountSelfPage,
  })),
);
const ForcePasswordPage = lazy(() =>
  import("../features/account-self/force-password-page").then((module) => ({
    default: module.ForcePasswordPage,
  })),
);
const SettingsPage = lazy(() =>
  import("../features/settings/settings-page").then((module) => ({ default: module.SettingsPage })),
);
const BackupPage = lazy(() =>
  import("../features/backup/backup-page").then((module) => ({ default: module.BackupPage })),
);
const AcademicYearPage = lazy(() =>
  import("../features/master-data/master-data-page").then((module) => ({
    default: module.AcademicYearPage,
  })),
);
const ClassesPage = lazy(() =>
  import("../features/master-data/master-data-page").then((module) => ({
    default: module.ClassesPage,
  })),
);
const SchedulePage = lazy(() =>
  import("../features/schedules/schedule-page").then((module) => ({ default: module.SchedulePage })),
);
const CalendarPage = lazy(() =>
  import("../features/calendar/calendar-page").then((module) => ({ default: module.CalendarPage })),
);
const QrPage = lazy(() =>
  import("../features/qr/qr-page").then((module) => ({ default: module.QrPage })),
);
const DevicePage = lazy(() =>
  import("../features/devices/device-page").then((module) => ({ default: module.DevicePage })),
);
const ScannerPage = lazy(() =>
  import("../features/scanner/scanner-page").then((module) => ({ default: module.ScannerPage })),
);
const RequestsPage = lazy(() =>
  import("../features/requests/requests-page").then((module) => ({ default: module.RequestsPage })),
);
const PortalPage = lazy(() =>
  import("../features/portal/portal-page").then((module) => ({ default: module.PortalPage })),
);
const ReportsPage = lazy(() =>
  import("../features/reports/reports-page").then((module) => ({ default: module.ReportsPage })),
);
const AuditPage = lazy(() =>
  import("../features/audit/audit-page").then((module) => ({ default: module.AuditPage })),
);

function RequireSession() {
  const { user, isLoading, isConfigured } = useAuth();
  if (isLoading) return <div className="screen-center"><div className="loader" aria-label="Memuat sesi" /></div>;
  if (!isConfigured) return <Navigate to="/setup" replace />;
  if (!user) return <Navigate to="/login" replace />;
  return <Outlet />;
}

function PublicOnly() {
  const { user, isLoading } = useAuth();
  if (isLoading) return <div className="screen-center"><div className="loader" aria-label="Memuat sesi" /></div>;
  if (user) return <Navigate to="/dashboard" replace />;
  return <Outlet />;
}

function SuspensePage({ children }: { children: ReactNode }) {
  return <Suspense fallback={<PageFallback />}>{children}</Suspense>;
}

export const router = createBrowserRouter([
  {
    errorElement: <RouteErrorPage />,
    children: [
      { path: "/setup", element: <SuspensePage><SetupPage /></SuspensePage> },
      {
        element: <PublicOnly />,
        children: [
          { path: "/login", element: <SuspensePage><LoginPage /></SuspensePage> },
        ],
      },
      {
        element: <RequireSession />,
        children: [
          {
            element: <AppShell />,
            children: [
              { path: "/dashboard", element: <DashboardPage /> },
              { path: "/portal", element: <PortalPage /> },
              { path: "/akun", element: <AccountsPage /> },
              { path: "/akun-saya", element: <AccountSelfPage /> },
              { path: "/ganti-password", element: <ForcePasswordPage /> },
              { path: "/pengaturan", element: <SettingsPage /> },
              { path: "/backup", element: <BackupPage /> },
              { path: "/tahun-ajaran", element: <AcademicYearPage /> },
              { path: "/kelas", element: <ClassesPage /> },
              { path: "/data-master", element: <Navigate to="/kelas" replace /> },
              { path: "/jadwal", element: <SchedulePage /> },
              { path: "/kalender", element: <CalendarPage /> },
              { path: "/qr", element: <QrPage /> },
              { path: "/perangkat", element: <DevicePage /> },
              { path: "/scan", element: <ScannerPage /> },
              { path: "/pengajuan", element: <RequestsPage /> },
              { path: "/laporan", element: <ReportsPage /> },
              { path: "/audit", element: <AuditPage /> },
            ],
          },
        ],
      },
      { path: "*", element: <Navigate to="/dashboard" replace /> },
    ],
  },
]);
