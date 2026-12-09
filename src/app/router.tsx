import { createBrowserRouter, Navigate, Outlet } from "react-router-dom";
import { useAuth } from "./auth-provider";
import { LoginPage } from "../features/auth/login-page";
import { AppShell } from "../components/layout/app-shell";
import { SetupPage } from "../features/auth/setup-page";
import { DashboardPage } from "../features/dashboard/dashboard-page";
import { MasterDataPage } from "../features/master-data/master-data-page";
import { SchedulePage } from "../features/schedules/schedule-page";
import { CalendarPage } from "../features/calendar/calendar-page";
import { QrPage } from "../features/qr/qr-page";
import { DevicePage } from "../features/devices/device-page";
import { ScannerPage } from "../features/scanner/scanner-page";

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
          { path: "/data-master", element: <MasterDataPage /> },
          { path: "/jadwal", element: <SchedulePage /> },
          { path: "/kalender", element: <CalendarPage /> },
          { path: "/qr", element: <QrPage /> },
          { path: "/perangkat", element: <DevicePage /> },
          { path: "/scan", element: <ScannerPage /> },
        ],
      },
    ],
  },
  { path: "*", element: <Navigate to="/dashboard" replace /> },
]);