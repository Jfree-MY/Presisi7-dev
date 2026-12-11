import { useState, type FormEvent } from "react";
import { KeyRound, ShieldCheck } from "lucide-react";
import { useAuth } from "../../app/auth-provider";
import { evaluatePassword, MAX_PASSWORD_LENGTH, MIN_PASSWORD_LENGTH } from "../../lib/password-policy";
import { getSupabase } from "../../lib/supabase";

export function PasswordChangePanel({
  forced = false,
  onChanged,
}: {
  forced?: boolean;
  onChanged?: () => void;
}) {
  const { user } = useAuth();
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    setNotice(null);

    if (password !== confirmation) {
      setError("Konfirmasi kata sandi tidak cocok.");
      return;
    }

    setIsSaving(true);
    try {
      const fullName = user?.user_metadata?.full_name;
      const evaluation = await evaluatePassword(password, {
        fullName: typeof fullName === "string" ? fullName : null,
        email: user?.email ?? null,
      });
      if (!evaluation.ok) {
        setError(evaluation.message);
        return;
      }

      const { error: updateError } = await getSupabase().auth.updateUser({ password });
      if (updateError) throw updateError;

      const { data: markData, error: markError } = await getSupabase().rpc(
        "rpc_mark_password_changed",
      );
      if (markError) throw markError;
      const markPayload = markData as { success?: boolean; message?: string } | null;
      if (markPayload && markPayload.success === false) {
        throw new Error(markPayload.message ?? "Status password sementara gagal diperbarui.");
      }

      setPassword("");
      setConfirmation("");
      setNotice("Kata sandi berhasil diperbarui. Gunakan kata sandi baru pada login berikutnya.");
      onChanged?.();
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
            <KeyRound size={16} aria-hidden="true" />{" "}
            {forced ? "Ganti kata sandi sementara" : "Keamanan akun"}
          </h2>
          <p className="muted">
            {forced
              ? "Akun ini masih memakai kata sandi sementara dari admin. Ganti sekarang sebelum melanjutkan."
              : "Ganti kata sandi portal Anda sendiri tanpa menunggu admin."}
          </p>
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
            placeholder={`Minimal ${MIN_PASSWORD_LENGTH} karakter`}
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

        <p className="field-hint form-field-full">
          Kata sandi {MIN_PASSWORD_LENGTH}-{MAX_PASSWORD_LENGTH} karakter. Hindari nama sendiri, NIS,
          dan kata sandi yang pernah bocor.
        </p>

        <div className="modal-actions form-field-full">
          <button type="submit" className="button-primary" disabled={isSaving}>
            {isSaving ? "Memeriksa dan menyimpan..." : "Perbarui kata sandi"}
          </button>
        </div>
      </form>
    </section>
  );
}
