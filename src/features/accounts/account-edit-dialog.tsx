import { useEffect, useState, type FormEvent } from "react";
import { Modal } from "../../components/ui/modal";
import { invokeEdgeFunction } from "../../lib/functions";
import { evaluatePassword, MAX_PASSWORD_LENGTH, MIN_PASSWORD_LENGTH } from "../../lib/password-policy";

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
  const [password, setPassword] = useState("");
  const [passwordConfirmation, setPasswordConfirmation] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    if (!open || !account) return;
    setFullName(account.full_name);
    setEmail(account.email ?? "");
    setNis(account.nis ?? "");
    setPassword("");
    setPasswordConfirmation("");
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
        if (password.length > 0 || passwordConfirmation.length > 0) {
          if (password.length < MIN_PASSWORD_LENGTH || password.length > MAX_PASSWORD_LENGTH) {
            setError(`Kata sandi baru harus ${MIN_PASSWORD_LENGTH}-${MAX_PASSWORD_LENGTH} karakter.`);
            setIsSaving(false);
            return;
          }
          if (password !== passwordConfirmation) {
            setError("Konfirmasi kata sandi tidak cocok.");
            setIsSaving(false);
            return;
          }
          const evaluation = await evaluatePassword(password, {
            nis: normalizedNis,
            fullName: name,
          });
          if (!evaluation.ok) {
            setError(evaluation.message);
            setIsSaving(false);
            return;
          }
        }
        await invokeEdgeFunction("admin-update-account", {
          action: "update_student",
          user_id: account.user_id,
          full_name: name,
          nis: normalizedNis,
          ...(password ? { password } : {}),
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
          : "Perbarui NIS, nama, dan kata sandi siswa. Alias login siswa otomatis mengikuti NIS baru."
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
        ) : (
          <>
            <div className="form-field">
              <label className="field-label" htmlFor="edit-student-password">Kata sandi baru</label>
              <input
                id="edit-student-password"
                type="password"
                autoComplete="new-password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                disabled={isSaving}
                placeholder="Kosongkan bila tidak diubah"
              />
            </div>
            <div className="form-field">
              <label className="field-label" htmlFor="edit-student-password-confirm">Ulangi kata sandi</label>
              <input
                id="edit-student-password-confirm"
                type="password"
                autoComplete="new-password"
                value={passwordConfirmation}
                onChange={(event) => setPasswordConfirmation(event.target.value)}
                disabled={isSaving}
                placeholder="Ulangi kata sandi baru"
              />
            </div>
            <p className="field-hint form-field-full">
              Kata sandi 8-72 karakter dan tidak boleh pernah muncul dalam kebocoran data. Biarkan kosong bila tidak ingin mengubah kata sandi siswa.
            </p>
          </>
        )}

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
