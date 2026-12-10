import { useEffect, useState, type FormEvent } from "react";
import { Modal } from "../../components/ui/modal";
import { invokeEdgeFunction } from "../../lib/functions";

export type EditableAccount = {
  user_id: string;
  kind: "master" | "siswa";
  full_name: string;
  email?: string | null;
  nis?: string | null;
};

type Props = {
  open: boolean;
  account: EditableAccount | null;
  onClose: () => void;
  onSaved: (message: string) => void;
};

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function AccountEditDialog({ open, account, onClose, onSaved }: Props) {
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [nis, setNis] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    if (!open || !account) return;
    setFullName(account.full_name);
    setEmail(account.email ?? "");
    setNis(account.nis ?? "");
    setError(null);
    setIsSaving(false);
  }, [open, account]);

  if (!account) return null;

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);

    const name = fullName.trim();
    if (name.length < 2 || name.length > 160) {
      setError("Nama lengkap harus 2-160 karakter.");
      return;
    }

    setIsSaving(true);
    try {
      if (account.kind === "master") {
        const normalizedEmail = email.trim().toLowerCase();
        if (!EMAIL_PATTERN.test(normalizedEmail)) {
          setError("Email tidak valid.");
          setIsSaving(false);
          return;
        }
        await invokeEdgeFunction("admin-update-account", {
          action: "update_master",
          user_id: account.user_id,
          full_name: name,
          email: normalizedEmail,
        });
        onSaved(`Akun master ${name} diperbarui.`);
      } else {
        const normalizedNis = nis.trim();
        if (normalizedNis.length < 1 || normalizedNis.length > 40) {
          setError("NIS harus 1-40 karakter.");
          setIsSaving(false);
          return;
        }
        await invokeEdgeFunction("admin-update-account", {
          action: "update_student",
          user_id: account.user_id,
          full_name: name,
          nis: normalizedNis,
        });
        onSaved(`Akun siswa ${name} diperbarui.`);
      }
      onClose();
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : "Akun gagal diperbarui.");
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={account.kind === "master" ? "Ubah akun master" : "Ubah akun siswa"}
      description={
        account.kind === "master"
          ? "Perbarui nama lengkap dan email login akun master."
          : "Perbarui NIS dan nama siswa. Alias login siswa otomatis mengikuti NIS baru."
      }
    >
      <form className="form-grid" onSubmit={handleSubmit}>
        {account.kind === "siswa" ? (
          <div className="form-field form-field-full">
            <label className="field-label" htmlFor="edit-account-nis">NIS</label>
            <input
              id="edit-account-nis"
              value={nis}
              onChange={(event) => setNis(event.target.value)}
              disabled={isSaving}
            />
          </div>
        ) : null}

        <div className="form-field form-field-full">
          <label className="field-label" htmlFor="edit-account-name">Nama lengkap</label>
          <input
            id="edit-account-name"
            value={fullName}
            onChange={(event) => setFullName(event.target.value)}
            disabled={isSaving}
          />
        </div>

        {account.kind === "master" ? (
          <div className="form-field form-field-full">
            <label className="field-label" htmlFor="edit-account-email">Email login</label>
            <input
              id="edit-account-email"
              type="email"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              disabled={isSaving}
            />
          </div>
        ) : null}

        {error ? <p className="alert-error form-field-full" role="alert">{error}</p> : null}

        <div className="modal-actions form-field-full">
          <button type="button" className="button-quiet" onClick={onClose} disabled={isSaving}>Batal</button>
          <button type="submit" className="button-primary" disabled={isSaving}>
            {isSaving ? "Menyimpan..." : "Simpan perubahan"}
          </button>
        </div>
      </form>
    </Modal>
  );
}
