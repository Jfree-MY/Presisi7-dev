import type { ReactNode } from "react";
import { AlertTriangle } from "lucide-react";

type Props = {
  title: string;
  description: string;
  detail?: string | null;
  actions?: ReactNode;
};

export function FatalErrorScreen({ title, description, detail, actions }: Props) {
  return (
    <div className="fatal-error" role="alert">
      <div className="fatal-error-card">
        <div className="fatal-error-icon">
          <AlertTriangle size={26} aria-hidden="true" />
        </div>
        <h1>{title}</h1>
        <p>{description}</p>
        {detail ? <pre className="fatal-error-detail">{detail}</pre> : null}
        {actions ? <div className="fatal-error-actions">{actions}</div> : null}
      </div>
    </div>
  );
}
