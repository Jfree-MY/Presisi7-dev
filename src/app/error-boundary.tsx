import { Component, type ErrorInfo, type ReactNode } from "react";
import { FatalErrorScreen } from "../components/layout/fatal-error";

type Props = { children: ReactNode };
type State = { error: Error | null };

export class AppErrorBoundary extends Component<Props, State> {
  override state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  override componentDidCatch(error: Error, info: ErrorInfo) {
    console.error("Kesalahan aplikasi:", error, info.componentStack);
  }

  override render() {
    if (this.state.error) {
      return (
        <FatalErrorScreen
          title="Aplikasi gagal dimuat"
          description="Terjadi kesalahan tak terduga. Muat ulang halaman. Bila masalah berulang, hubungi Admin sekolah."
          detail={import.meta.env.DEV ? this.state.error.message : null}
          actions={
            <>
              <button type="button" className="button-primary" onClick={() => window.location.reload()}>
                Muat ulang
              </button>
              <a className="button-outline" href="/dashboard">
                Kembali ke dashboard
              </a>
            </>
          }
        />
      );
    }
    return this.props.children;
  }
}
