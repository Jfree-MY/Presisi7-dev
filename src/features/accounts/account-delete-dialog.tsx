import { useEffect, useState } from "react";
import { AlertTriangle } from "lucide-react";
import { Modal } from "../../components/ui/modal";
import { invokeEdgeFunction } from "../../lib/functions";

export type DeleteAccountTarget = {
  user_id: string;
  full_name: string;
  role: string;
};

type DeleteData = {
  deleted_count: number;
  failed_count: number;
  failed: Array<{ user_id: string; reason: string }>;
};

type Props = {
  open: boolean;
  accounts: DeleteAccountTarget[];
  onClose: () => void;
  onDeleted: (message: string, failed: Array<{ user_id: string; reason: string }>) => void;
};

export function AccountDeleteDialog({ open, accounts, onClose, onDeleted }: Props) {
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setIsSaving(false);
      setError(null);
    }
  }, [open]);

  const handleDelete = async () => {
    setIsSaving(true);
    setError(null);
    try {
      const result = await invokeEdgeFunction<DeleteData>("admin-delete-accounts", {
        accounts: accounts.map((account) => ({ user_id: account.user_id })),
      });
      if (result.deleted_count === 0) {
        setError(result.failed[0]?.reason ?? "Tidak ada akun yang dihapus.");
        return;
      }
      onDeleted(
        `${result.deleted_count} akun dihapus.${result.failed_count > 0 ? ` ${result.failed_count} akun gagal dihapus.` : ""}`,
        result.failed,
      );
      onClose();
    } catch (deleteError) {
      setError(deleteError instanceof Error ? deleteError.message : "Akun gagal dihapus.");
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Hapus akun terpilih"
      description={`${accounts.length} akun akan dihapus permanen. Untuk akun siswa, data siswa, kartu QR, enrollment, dan riwayat terkait juga dihapus.`}
    >
      <div className="import-body">
        <div className="import-failures" role="alert">
          <strong>Periksa daftar akun</strong>
          <ul>
            {accounts.slice(0, 12).map((account) => (
              <li key={account.user_id}>
                <span>{account.full_name}</span>
                <span>{account.role}</span>
              </li>
            ))}
          </ul>
          {accounts.length > 12 ? <p className="field-hint">Menampilkan 12 akun pertama.</p> : null}
        </div>

        <p className="alert-warning">
          <AlertTriangle size={16} aria-hidden="true" /> Akun dan data siswa yang dihapus tidak dapat dikembalikan. Kartu QR siswa ikut dihapus.
        </p>

        {error ? <p className="alert-error" role="alert">{error}</p> : null}

        <div className="modal-actions">
          <button type="button" className="button-quiet" onClick={onClose} disabled={isSaving}>Batal</button>
          <button type="button" className="button-danger" onClick={() => void handleDelete()} disabled={isSaving}>
            {isSaving ? "Menghapus..." : `Hapus ${accounts.length} akun`}
          </button>
        </div>
      </div>
    </Modal>
  );
}
