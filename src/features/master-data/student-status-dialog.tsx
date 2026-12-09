import { newUuid } from "../../lib/uuid";
import { useEffect, useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { z } from "zod";
import { Modal } from "../../components/ui/modal";
import { getSupabase } from "../../lib/supabase";
import { unwrapRpc } from "../../lib/rpc";
import type { StudentRow } from "./queries";

const schema = z.object({
  reason: z.string().trim().min(5, "Alasan minimal 5 karakter.").max(300, "Maksimal 300 karakter."),
});

type Values = z.infer<typeof schema>;

type Props = {
  student: StudentRow | null;
  onClose: () => void;
  onSaved: (message: string) => void;
};

export function StudentStatusDialog({ student, onClose, onSaved }: Props) {
  const queryClient = useQueryClient();
  const [serverError, setServerError] = useState<string | null>(null);
  const isActivating = student?.is_active === false;
  const { register, handleSubmit, reset, formState: { errors } } = useForm<Values>({
    resolver: zodResolver(schema),
    defaultValues: { reason: "" },
  });

  useEffect(() => {
    if (student) {
      setServerError(null);
      reset({ reason: "" });
    }
  }, [student, reset]);

  const mutation = useMutation({
    mutationFn: async (values: Values) => {
      if (!student) throw new Error("Siswa tidak dipilih.");
      const { data, error } = await getSupabase().rpc("rpc_set_student_active", {
        p_student_id: student.id,
        p_is_active: !student.is_active,
        p_reason: values.reason,
        p_idempotency_key: newUuid(),
      });
      if (error) throw error;
      return unwrapRpc<{ id: string; is_active: boolean }>(data);
    },
    onSuccess: async (result) => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["students"] }),
        queryClient.invalidateQueries({ queryKey: ["enrollments"] }),
      ]);
      onSaved(result.is_active ? "Siswa diaktifkan kembali." : "Siswa dinonaktifkan.");
      onClose();
    },
    onError: (error) => {
      setServerError(error instanceof Error ? error.message : "Status siswa gagal diubah.");
    },
  });

  return (
    <Modal
      open={student !== null}
      onClose={onClose}
      title={isActivating ? "Aktifkan siswa" : "Nonaktifkan siswa"}
      description={
        student
          ? `${student.full_name} (${student.nis}). ${isActivating ? "Siswa akan dapat tercatat kembali." : "Enrollment aktif akan ditutup dan scan berikutnya ditolak."}`
          : undefined
      }
    >
      <form
        className="form-grid"
        onSubmit={handleSubmit((values) => {
          setServerError(null);
          mutation.mutate(values);
        })}
      >
        <div className="form-field form-field-full">
          <label className="field-label" htmlFor="status-reason">Alasan perubahan</label>
          <textarea
            id="status-reason"
            rows={3}
            placeholder={isActivating ? "Contoh: siswa kembali aktif" : "Contoh: siswa pindah sekolah"}
            {...register("reason")}
            aria-invalid={Boolean(errors.reason)}
          />
          {errors.reason ? <span className="field-error">{errors.reason.message}</span> : null}
        </div>
        {serverError ? <p className="alert-error form-field-full" role="alert">{serverError}</p> : null}
        <div className="modal-actions form-field-full">
          <button type="button" className="button-quiet" onClick={onClose}>Batal</button>
          <button type="submit" className={isActivating ? "button-primary" : "button-danger"} disabled={mutation.isPending}>
            {mutation.isPending ? "Menyimpan..." : isActivating ? "Aktifkan siswa" : "Nonaktifkan siswa"}
          </button>
        </div>
      </form>
    </Modal>
  );
}

