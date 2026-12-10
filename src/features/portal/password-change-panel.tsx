import { useState, type FormEvent } from "react";
import { KeyRound, ShieldCheck } from "lucide-react";
import { getSupabase } from "../../lib/supabase";

const MIN_LENGTH = 8;
const MAX_LENGTH = 72;

export function PasswordChangePanel() {
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    setNotice(null);

    if (password.length < MIN_LENGTH) {
      setError(`Kata sandi baru minimal ${MIN_LENGTH} karakter.`);
      return;
    }
    if (password.length > MAX_LENGTH) {
      setError(`Kata sandi baru maksimal ${MAX_LENGTH} karakter.`);
      return;
    }
    if (password !== confirmation) {
      setError("Konfirmasi kata sandi tidak cocok.");
      return;
    }

    setIsSaving(true);
    try {
      const { error: updateError } = await getSupabase().auth.updateUser({ password });
      if (updateError) throw updateError;
      setPassword("");
      setConfirmation("");
      setNotice("Kata sandi berhasil diperbarui. Gunakan kata sandi baru pada login berikutnya.");
    } catch (updateFailure) {
      setError(
        updateFailure instanceof Error
          ? updateFailure.message
          : "Kata sandi gagal diperbarui. Coba kembali.",
      );
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <section className="panel portal-password" aria-labelledby="portal-password-title">
      <div className="panel-head">
        <div>
          <h2 id="portal-password-title">
            <KeyRound size={16} aria-hidden="true" /> Keamanan akun
          </h2>
          <p className="muted">Ganti kata sandi portal Anda sendiri tanpa menunggu admin.</p>
        </div>
      </div>

      <form className="form-grid" onSubmit={(event) => void handleSubmit(event)}>
        <div className="form-field form-field-full">
          <label className="field-label" htmlFor="portal-new-password">Kata sandi baru</label>
          <input
            id="portal-new-password"
            type="password"
            autoComplete="new-password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            disabled={isSaving}
            aria-invalid={Boolean(error)}
          />
        </div>
        <div className="form-field form-field-full">
          <label className="field-label" htmlFor="portal-confirm-password">Ulangi kata sandi baru</label>
          <input
            id="portal-confirm-password"
            type="password"
            autoComplete="new-password"
            value={confirmation}
            onChange={(event) => setConfirmation(event.target.value)}
            disabled={isSaving}
            aria-invalid={Boolean(error)}
          />
        </div>

        {error ? <p className="alert-error form-field-full" role="alert">{error}</p> : null}
        {notice ? (
          <p className="alert-success form-field-full" role="status">
            <ShieldCheck size={15} aria-hidden="true" /> {notice}
          </p>
        ) : null}

        <div className="modal-actions form-field-full">
          <button type="submit" className="button-primary" disabled={isSaving}>
            {isSaving ? "Menyimpan..." : "Perbarui kata sandi"}
          </button>
        </div>
      </form>
    </section>
  );
}
