import { createBrowserRouter, Navigate, Outlet } from "react-router-dom";
import { useAuth } from "./auth-provider";
import { LoginPage } from "../features/auth/login-page";
import { AppShell } from "../components/layout/app-shell";
import { SetupPage } from "../features/auth/setup-page";
import { DashboardPage } from "../features/dashboard/dashboard-page";
import { AccountsPage } from "../features/accounts/accounts-page";
import { AcademicYearPage, ClassesPage } from "../features/master-data/master-data-page";
import { SchedulePage } from "../features/schedules/schedule-page";
import { CalendarPage } from "../features/calendar/calendar-page";
import { QrPage } from "../features/qr/qr-page";
import { DevicePage } from "../features/devices/device-page";
import { ScannerPage } from "../features/scanner/scanner-page";
import { RequestsPage } from "../features/requests/requests-page";
import { PortalPage } from "../features/portal/portal-page";
import { ReportsPage } from "../features/reports/reports-page";
import { AuditPage } from "../features/audit/audit-page";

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

export const router = createBrowserRouter([
  { path: "/setup", element: <SetupPage /> },
  {
    element: <PublicOnly />,
    children: [{ path: "/login", element: <LoginPage /> }],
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
]);