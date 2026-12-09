import { useEffect, useState } from "react";
import { Copy, Download } from "lucide-react";
import { Modal } from "../../components/ui/modal";
import { downloadCredentialCsv } from "../../lib/xlsx";

export type CredentialRow = {
  full_name: string;
  email: string;
  password: string;
};

type Props = {
  open: boolean;
  onClose: () => void;
  credentials: CredentialRow[];
  failures?: Array<{ label: string; reason: string }>;
};

export function CredentialsDialog({ open, onClose, credentials, failures = [] }: Props) {
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (open) setCopied(false);
  }, [open]);

  const copyAll = async () => {
    const text = credentials
      .map((row) => `${row.full_name}\t${row.email}\t${row.password}`)
      .join("\n");
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Kredensial akun baru"
      description="Password hanya ditampilkan sekali. Unduh atau salin sekarang, lalu minta pengguna menggantinya setelah login."
    >
      <div className="credential-list">
        {credentials.map((row) => (
          <div key={row.email} className="credential-row">
            <div>
              <strong>{row.full_name}</strong>
              <span>{row.email}</span>
            </div>
            <code>{row.password}</code>
          </div>
        ))}
      </div>

      {failures.length > 0 ? (
        <div className="import-failures" role="status">
          <strong>{failures.length} baris tidak dibuat</strong>
          <ul>
            {failures.map((failure) => (
              <li key={`${failure.label}-${failure.reason}`}>
                <span>{failure.label}</span>
                <span>{failure.reason}</span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      <div className="modal-actions">
        <button type="button" className="button-quiet" onClick={() => void copyAll()}>
          <Copy size={15} aria-hidden="true" /> {copied ? "Tersalin" : "Salin semua"}
        </button>
        <button
          type="button"
          className="button-outline"
          onClick={() => downloadCredentialCsv("kredensial-akun.csv", credentials)}
        >
          <Download size={15} aria-hidden="true" /> Unduh CSV
        </button>
        <button type="button" className="button-primary" onClick={onClose}>Selesai</button>
      </div>
    </Modal>
  );
}
