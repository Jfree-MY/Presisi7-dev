import { Link, isRouteErrorResponse, useRouteError } from "react-router-dom";
import { FatalErrorScreen } from "./fatal-error";

export function RouteErrorPage() {
  const error = useRouteError();

  let detail: string | null = null;
  if (isRouteErrorResponse(error)) {
    detail = `${error.status} ${error.statusText}`.trim();
  } else if (error instanceof Error) {
    detail = error.message;
  }

  return (
    <FatalErrorScreen
      title="Halaman gagal dimuat"
      description="Halaman ini tidak dapat ditampilkan. Coba muat ulang atau kembali ke dashboard."
      detail={detail}
      actions={
        <>
          <button type="button" className="button-primary" onClick={() => window.location.reload()}>
            Muat ulang
          </button>
          <Link className="button-outline" to="/dashboard">
            Kembali ke dashboard
          </Link>
        </>
      }
    />
  );
}
