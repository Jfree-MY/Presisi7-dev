import { StrictMode } from "react";
import ReactDOM from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { RouterProvider } from "react-router-dom";
import { router } from "./app/router";
import { AuthProvider } from "./app/auth-provider";
import { BrandingProvider } from "./app/branding-provider";
import { SessionQueryReset } from "./app/session-query-reset";
import { AppErrorBoundary } from "./app/error-boundary";
import { installPreloadRecovery } from "./lib/preload-recovery";
import "@fontsource-variable/plus-jakarta-sans";
import "./styles/globals.css";

installPreloadRecovery();

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      retry: 1,
      refetchOnWindowFocus: false,
    },
    mutations: { retry: 0 },
  },
});

ReactDOM.createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <AppErrorBoundary>
      <QueryClientProvider client={queryClient}>
        <BrandingProvider>
          <AuthProvider>
            <SessionQueryReset />
            <RouterProvider router={router} />
          </AuthProvider>
        </BrandingProvider>
      </QueryClientProvider>
    </AppErrorBoundary>
  </StrictMode>,
);
