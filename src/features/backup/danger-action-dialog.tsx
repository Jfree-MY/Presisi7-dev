import { useEffect, useId, useMemo, useState, type ReactNode } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { AlertTriangle } from "lucide-react";
import { Modal } from "../../components/ui/modal";

type Props = {
  open: boolean;
  onClose: () => void;
  title: string;
  description: string;
  phrase: string;
  confirmLabel: string;
  warning: ReactNode;
  onConfirm: (reason: string) => Promise<void>;
};

type Values = { reason: string; confirmation: string };

export function DangerActionDialog({
  open,
  onClose,
  title,
  description,
  phrase,
  confirmLabel,
  warning,
  onConfirm,
}: Props) {
  const reasonId = useId();
  const confirmationId = useId();
  const [serverError, setServerError] = useState<string | null>(null);
  const [isPending, setIsPending] = useState(false);

  const schema = useMemo(
    () =>
      z.object({
        reason: z.string().trim().min(5, "Alasan minimal 5 karakter.").max(300, "Maksimal 300 karakter."),
        confirmation: z
          .string()
          .trim()
          .refine((value) => value.toUpperCase() === phrase, `Ketik ${phrase} persis seperti contoh.`),
      }),
    [phrase],
  );

  const { register, handleSubmit, reset, formState: { errors } } = useForm<Values>({
    resolver: zodResolver(schema),
    defaultValues: { reason: "", confirmation: "" },
  });

  useEffect(() => {
    if (open) {
      setServerError(null);
      setIsPending(false);
      reset({ reason: "", confirmation: "" });
    }
  }, [open, reset]);

  return (
    <Modal open={open} onClose={onClose} title={title} description={description}>
      <form
        className="form-grid"
        onSubmit={handleSubmit(async (values) => {
          setServerError(null);
          setIsPending(true);
          try {
            await onConfirm(values.reason);
            onClose();
          } catch (error) {
            setServerError(error instanceof Error ? error.message : "Tindakan gagal diproses.");
          } finally {
            setIsPending(false);
          }
        })}
      >
        <div className="danger-dialog-warning form-field-full">
          <AlertTriangle size={18} aria-hidden="true" />
          <div>{warning}</div>
        </div>

        <div className="form-field form-field-full">
          <label className="field-label" htmlFor={reasonId}>Alasan</label>
          <textarea
            id={reasonId}
            rows={3}
            placeholder="Contoh: data uji dibersihkan sebelum tahun ajaran baru"
            {...register("reason")}
            aria-invalid={Boolean(errors.reason)}
            disabled={isPending}
          />
          {errors.reason ? <span className="field-error">{errors.reason.message}</span> : null}
        </div>

        <div className="form-field form-field-full">
          <label className="field-label" htmlFor={confirmationId}>
            Ketik <strong>{phrase}</strong> untuk melanjutkan
          </label>
          <input
            id={confirmationId}
            autoComplete="off"
            autoCapitalize="characters"
            spellCheck={false}
            {...register("confirmation")}
            aria-invalid={Boolean(errors.confirmation)}
            disabled={isPending}
          />
          {errors.confirmation ? <span className="field-error">{errors.confirmation.message}</span> : null}
        </div>

        {serverError ? <p className="alert-error form-field-full" role="alert">{serverError}</p> : null}

        <div className="modal-actions form-field-full">
          <button type="button" className="button-quiet" onClick={onClose} disabled={isPending}>Batal</button>
          <button type="submit" className="button-danger" disabled={isPending}>
            {isPending ? "Memproses..." : confirmLabel}
          </button>
        </div>
      </form>
    </Modal>
  );
}
