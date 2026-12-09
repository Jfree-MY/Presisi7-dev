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
    start_date: z.string().min(1, "Tanggal mulai wajib diisi."),
    end_date: z.string().min(1, "Tanggal selesai wajib diisi."),
    day_type: z.enum(["holiday", "no_school"]),
    description: z.string().trim().min(2, "Minimal 2 karakter.").max(300, "Maksimal 300 karakter."),
  })
  .refine((values) => values.end_date >= values.start_date, {
    path: ["end_date"],
    message: "Tanggal selesai tidak boleh sebelum tanggal mulai.",
  });

type Values = z.infer<typeof schema>;

type Props = {
  open: boolean;
  onClose: () => void;
  onSaved: (message: string) => void;
  defaultDate?: string;
};

export function HolidayDialog({ open, onClose, onSaved, defaultDate = "" }: Props) {
  const queryClient = useQueryClient();
  const [serverError, setServerError] = useState<string | null>(null);
  const { register, handleSubmit, reset, formState: { errors } } = useForm<Values>({
    resolver: zodResolver(schema),
    defaultValues: { start_date: "", end_date: "", day_type: "holiday", description: "" },
  });

  useEffect(() => {
    if (!open) return;
    setServerError(null);
    reset({
      start_date: defaultDate,
      end_date: defaultDate,
      day_type: "holiday",
      description: "",
    });
  }, [open, defaultDate, reset]);

  const mutation = useMutation({
    mutationFn: async (values: Values) => {
      const { data, error } = await getSupabase().rpc("rpc_save_holiday", {
        p_start_date: values.start_date,
        p_end_date: values.end_date,
        p_day_type: values.day_type,
        p_description: values.description,
        p_idempotency_key: newUuid(),
      });
      if (error) throw error;
      return unwrapRpc<{ inserted_count: number; skipped_count: number }>(data);
    },
    onSuccess: async (result) => {
      await queryClient.invalidateQueries({ queryKey: ["calendar"] });
      const suffix = result.skipped_count > 0 ? `, ${result.skipped_count} tanggal dilewati` : "";
      onSaved(`${result.inserted_count} hari libur ditambahkan${suffix}.`);
      onClose();
    },
    onError: (error) => {
      setServerError(error instanceof Error ? error.message : "Hari libur gagal disimpan.");
    },
  });

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Tambah hari libur"
      description="Gunakan rentang tanggal untuk libur beberapa hari. Tanggal yang sudah ada akan dilewati."
    >
      <form
        className="form-grid"
        onSubmit={handleSubmit((values) => {
          setServerError(null);
          mutation.mutate(values);
        })}
      >
        <div className="form-field">
          <label className="field-label" htmlFor="holiday-start">Tanggal mulai</label>
          <input id="holiday-start" type="date" {...register("start_date")} aria-invalid={Boolean(errors.start_date)} />
          {errors.start_date ? <span className="field-error">{errors.start_date.message}</span> : null}
        </div>
        <div className="form-field">
          <label className="field-label" htmlFor="holiday-end">Tanggal selesai</label>
          <input id="holiday-end" type="date" {...register("end_date")} aria-invalid={Boolean(errors.end_date)} />
          {errors.end_date ? <span className="field-error">{errors.end_date.message}</span> : null}
        </div>
        <div className="form-field form-field-full">
          <label className="field-label" htmlFor="holiday-type">Jenis hari</label>
          <select id="holiday-type" {...register("day_type")}>
            <option value="holiday">Libur</option>
            <option value="no_school">Tanpa kegiatan belajar</option>
          </select>
        </div>
        <div className="form-field form-field-full">
          <label className="field-label" htmlFor="holiday-description">Keterangan</label>
          <input id="holiday-description" placeholder="Contoh: Libur semester ganjil" {...register("description")} aria-invalid={Boolean(errors.description)} />
          {errors.description ? <span className="field-error">{errors.description.message}</span> : null}
        </div>
        {serverError ? <p className="alert-error form-field-full" role="alert">{serverError}</p> : null}
        <div className="modal-actions form-field-full">
          <button type="button" className="button-quiet" onClick={onClose}>Batal</button>
          <button type="submit" className="button-primary" disabled={mutation.isPending}>
            {mutation.isPending ? "Menyimpan..." : "Simpan hari libur"}
          </button>
        </div>
      </form>
    </Modal>
  );
}

