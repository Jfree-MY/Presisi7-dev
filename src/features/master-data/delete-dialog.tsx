import { useEffect, useId, useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { Modal } from "../../components/ui/modal";

const schema = z.object({
  reason: z.string().trim().min(5, "Alasan minimal 5 karakter.").max(300, "Maksimal 300 karakter."),
});

type Values = z.infer<typeof schema>;

type Props = {
  open: boolean;
  onClose: () => void;
  title: string;
  description: string;
  confirmLabel: string;
  onConfirm: (reason: string) => Promise<void>;
};

export function DeleteDialog({ open, onClose, title, description, confirmLabel, onConfirm }: Props) {
  const reasonId = useId();
  const [serverError, setServerError] = useState<string | null>(null);
  const [isPending, setIsPending] = useState(false);
  const { register, handleSubmit, reset, formState: { errors } } = useForm<Values>({
    resolver: zodResolver(schema),
    defaultValues: { reason: "" },
  });

  useEffect(() => {
    if (open) {
      setServerError(null);
      setIsPending(false);
      reset({ reason: "" });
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
            setServerError(error instanceof Error ? error.message : "Penghapusan gagal.");
          } finally {
            setIsPending(false);
          }
        })}
      >
        <div className="form-field form-field-full">
          <label className="field-label" htmlFor={reasonId}>Alasan</label>
          <textarea
            id={reasonId}
            rows={3}
            placeholder="Contoh: data duplikat saat input"
            {...register("reason")}
            aria-invalid={Boolean(errors.reason)}
          />
          {errors.reason ? <span className="field-error">{errors.reason.message}</span> : null}
        </div>
        {serverError ? <p className="alert-error form-field-full" role="alert">{serverError}</p> : null}
        <div className="modal-actions form-field-full">
          <button type="button" className="button-quiet" onClick={onClose} disabled={isPending}>Batal</button>
          <button type="submit" className="button-danger" disabled={isPending}>
            {isPending ? "Menghapus..." : confirmLabel}
          </button>
        </div>
      </form>
    </Modal>
  );
}
