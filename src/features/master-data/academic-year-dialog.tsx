import { newUuid } from "../../lib/uuid";
import { useEffect, useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { z } from "zod";
import { Modal } from "../../components/ui/modal";
import { getSupabase } from "../../lib/supabase";
import { unwrapRpc } from "../../lib/rpc";

const schema = z
  .object({
    name: z.string().trim().min(4, "Minimal 4 karakter.").max(32, "Maksimal 32 karakter."),
    start_date: z.string().min(1, "Tanggal mulai wajib diisi."),
    end_date: z.string().min(1, "Tanggal selesai wajib diisi."),
    activate: z.boolean(),
  })
  .refine((values) => values.end_date > values.start_date, {
    path: ["end_date"],
    message: "Tanggal selesai harus setelah tanggal mulai.",
  });

type Values = z.infer<typeof schema>;

type Props = {
  open: boolean;
  onClose: () => void;
  onSaved: (message: string) => void;
  hasActiveYear: boolean;
};

export function AcademicYearDialog({ open, onClose, onSaved, hasActiveYear }: Props) {
  const queryClient = useQueryClient();
  const [serverError, setServerError] = useState<string | null>(null);
  const { register, handleSubmit, reset, formState: { errors } } = useForm<Values>({
    resolver: zodResolver(schema),
    defaultValues: { name: "", start_date: "", end_date: "", activate: !hasActiveYear },
  });

  useEffect(() => {
    if (open) {
      setServerError(null);
      reset({ name: "", start_date: "", end_date: "", activate: !hasActiveYear });
    }
  }, [open, hasActiveYear, reset]);

  const mutation = useMutation({
    mutationFn: async (values: Values) => {
      const { data, error } = await getSupabase().rpc("rpc_save_academic_year", {
        p_name: values.name,
        p_start_date: values.start_date,
        p_end_date: values.end_date,
        p_activate: values.activate,
        p_idempotency_key: newUuid(),
      });
      if (error) throw error;
      return unwrapRpc<{ id: string; name: string; is_active: boolean }>(data);
    },
    onSuccess: async (result) => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["academic-years"] }),
        queryClient.invalidateQueries({ queryKey: ["classes"] }),
        queryClient.invalidateQueries({ queryKey: ["enrollments"] }),
        queryClient.invalidateQueries({ queryKey: ["students"] }),
      ]);
      onSaved(`Tahun ajaran ${result.name} dibuat${result.is_active ? " dan diaktifkan" : ""}.`);
      onClose();
    },
    onError: (error) => {
      setServerError(error instanceof Error ? error.message : "Tahun ajaran gagal dibuat.");
    },
  });

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Tambah tahun ajaran"
      description="Tahun ajaran aktif menjadi acuan kelas dan enrollment siswa."
    >
      <form
        className="form-grid"
        onSubmit={handleSubmit((values) => {
          setServerError(null);
          mutation.mutate(values);
        })}
      >
        <div className="form-field form-field-full">
          <label className="field-label" htmlFor="year-name">Nama tahun ajaran</label>
          <input id="year-name" placeholder="Contoh: 2026/2027" {...register("name")} aria-invalid={Boolean(errors.name)} />
          {errors.name ? <span className="field-error">{errors.name.message}</span> : null}
        </div>
        <div className="form-field">
          <label className="field-label" htmlFor="year-start">Tanggal mulai</label>
          <input id="year-start" type="date" {...register("start_date")} aria-invalid={Boolean(errors.start_date)} />
          {errors.start_date ? <span className="field-error">{errors.start_date.message}</span> : null}
        </div>
        <div className="form-field">
          <label className="field-label" htmlFor="year-end">Tanggal selesai</label>
          <input id="year-end" type="date" {...register("end_date")} aria-invalid={Boolean(errors.end_date)} />
          {errors.end_date ? <span className="field-error">{errors.end_date.message}</span> : null}
        </div>
        <label className="form-check form-field-full">
          <input type="checkbox" {...register("activate")} />
          <span>Jadikan tahun ajaran aktif</span>
        </label>
        {serverError ? <p className="alert-error form-field-full" role="alert">{serverError}</p> : null}
        <div className="modal-actions form-field-full">
          <button type="button" className="button-quiet" onClick={onClose}>Batal</button>
          <button type="submit" className="button-primary" disabled={mutation.isPending}>
            {mutation.isPending ? "Menyimpan..." : "Simpan tahun ajaran"}
          </button>
        </div>
      </form>
    </Modal>
  );
}

