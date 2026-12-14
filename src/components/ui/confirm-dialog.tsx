import { useEffect, useState, type ReactNode } from "react";
import { AlertTriangle } from "lucide-react";
import { Modal } from "./modal";

type Props = {
  open: boolean;
  onClose: () => void;
  title: string;
  description: string;
  confirmLabel: string;
  onConfirm: () => Promise<void>;
  tone?: "primary" | "danger";
  warning?: ReactNode;
};

export function ConfirmDialog({
  open,
  onClose,
  title,
  description,
  confirmLabel,
  onConfirm,
  tone = "primary",
  warning,
}: Props) {
  const [error, setError] = useState<string | null>(null);
  const [isPending, setIsPending] = useState(false);

  useEffect(() => {
    if (open) {
      setError(null);
      setIsPending(false);
    }
  }, [open]);

  return (
    <Modal open={open} onClose={onClose} title={title} description={description}>
      <div className="confirm-body">
        {warning ? (
          <div className="confirm-warning" role="note">
            <AlertTriangle size={17} aria-hidden="true" />
            <div>{warning}</div>
          </div>
        ) : null}
        {error ? <p className="alert-error" role="alert">{error}</p> : null}
        <div className="modal-actions">
          <button type="button" className="button-quiet" onClick={onClose} disabled={isPending}>
            Batal
          </button>
          <button
            type="button"
            className={tone === "danger" ? "button-danger" : "button-primary"}
            disabled={isPending}
            onClick={async () => {
              setError(null);
              setIsPending(true);
              try {
                await onConfirm();
                onClose();
              } catch (cause) {
                setError(cause instanceof Error ? cause.message : "Tindakan gagal diproses.");
              } finally {
                setIsPending(false);
              }
            }}
          >
            {isPending ? "Memproses..." : confirmLabel}
          </button>
        </div>
      </div>
    </Modal>
  );
}
