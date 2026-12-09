import { newUuid } from "../../lib/uuid";
import { useEffect, useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { z } from "zod";
import { Modal } from "../../components/ui/modal";
import { getSupabase } from "../../lib/supabase";
import { unwrapRpc } from "../../lib/rpc";
import type { Database } from "../../lib/database.types";

export type ScheduleRow = Database["public"]["Tables"]["schedules"]["Row"];

const schema = z.object({
  check_in_start: z.string().min(1, "Jam masuk wajib diisi."),
  on_time_until: z.string().min(1, "Batas tepat waktu wajib diisi."),
  late_grace_minutes: z.string().regex(/^\d+$/, "Isi angka 0-180."),
  check_in_end: z.string().min(1, "Batas masuk wajib diisi."),
  check_out_start: z.string().min(1, "Awal pulang wajib diisi."),
  check_out_end: z.string().min(1, "Akhir pulang wajib diisi."),
});

type Values = z.infer<typeof schema>;

type Props = {
  open: boolean;
  onClose: () => void;
  onSaved: (message: string) => void;
  classId: string | null;
  className: string;
  dayOfWeek: number;
  dayLabel: string;
  existing: ScheduleRow | null;
};

export function ScheduleDialog({
  open,
  onClose,
  onSaved,
  classId,
  className,
  dayOfWeek,
  dayLabel,
  existing,
}: Props) {
  const queryClient = useQueryClient();
  const [serverError, setServerError] = useState<string | null>(null);
  const { register, handleSubmit, reset, formState: { errors } } = useForm<Values>({
    resolver: zodResolver(schema),
    defaultValues: {
      check_in_start: "",
      on_time_until: "",
      late_grace_minutes: "0",
      check_in_end: "",
      check_out_start: "",
      check_out_end: "",
    },
  });

  useEffect(() => {
    if (!open) return;
    setServerError(null);
    reset({
      check_in_start: existing?.check_in_start?.slice(0, 5) ?? "",
      on_time_until: existing?.on_time_until?.slice(0, 5) ?? "",
      late_grace_minutes: String(existing?.late_grace_minutes ?? 0),
      check_in_end: existing?.check_in_end?.slice(0, 5) ?? "",
      check_out_start: existing?.check_out_start?.slice(0, 5) ?? "",
      check_out_end: existing?.check_out_end?.slice(0, 5) ?? "",
    });
  }, [open, existing, reset]);

  const saveMutation = useMutation({
    mutationFn: async (values: Values) => {
      if (classId) {
        const { data, error } = await getSupabase().rpc("rpc_save_schedule", {
          p_class_id: classId,
          p_day_of_week: dayOfWeek,
          p_check_in_start: values.check_in_start,
          p_on_time_until: values.on_time_until,
          p_late_grace_minutes: Number(values.late_grace_minutes),
          p_check_in_end: values.check_in_end,
          p_check_out_start: values.check_out_start,
          p_check_out_end: values.check_out_end,
          p_is_active: true,
          p_idempotency_key: newUuid(),
        });
        if (error) throw error;
        return unwrapRpc<{ id: string }>(data);
      }

      const { data, error } = await getSupabase().rpc("rpc_save_default_schedule", {
        p_day_of_week: dayOfWeek,
        p_check_in_start: values.check_in_start,
        p_on_time_until: values.on_time_until,
        p_late_grace_minutes: Number(values.late_grace_minutes),
        p_check_in_end: values.check_in_end,
        p_check_out_start: values.check_out_start,
        p_check_out_end: values.check_out_end,
        p_is_active: true,
        p_idempotency_key: newUuid(),
      });
      if (error) throw error;
      return unwrapRpc<{ id: string }>(data);
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["schedules"] });
      onSaved(`Jadwal ${className} hari ${dayLabel} disimpan.`);
      onClose();
    },
    onError: (error) => {
      setServerError(error instanceof Error ? error.message : "Jadwal gagal disimpan.");
    },
  });

  const disableMutation = useMutation({
    mutationFn: async () => {
      if (!existing) throw new Error("Jadwal belum diatur.");

      if (classId) {
        const { data, error } = await getSupabase().rpc("rpc_save_schedule", {
          p_class_id: classId,
          p_day_of_week: dayOfWeek,
          p_check_in_start: existing.check_in_start,
          p_on_time_until: existing.on_time_until,
          p_late_grace_minutes: existing.late_grace_minutes,
          p_check_in_end: existing.check_in_end,
          p_check_out_start: existing.check_out_start,
          p_check_out_end: existing.check_out_end,
          p_is_active: false,
          p_idempotency_key: newUuid(),
        });
        if (error) throw error;
        unwrapRpc<{ id: string }>(data);
        return;
      }

      const { data, error } = await getSupabase().rpc("rpc_save_default_schedule", {
        p_day_of_week: dayOfWeek,
        p_check_in_start: existing.check_in_start,
        p_on_time_until: existing.on_time_until,
        p_late_grace_minutes: existing.late_grace_minutes,
        p_check_in_end: existing.check_in_end,
        p_check_out_start: existing.check_out_start,
        p_check_out_end: existing.check_out_end,
        p_is_active: false,
        p_idempotency_key: newUuid(),
      });
      if (error) throw error;
      unwrapRpc<{ id: string }>(data);
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["schedules"] });
      onSaved(`Jadwal ${className} hari ${dayLabel} dinonaktifkan.`);
      onClose();
    },
    onError: (error) => {
      setServerError(error instanceof Error ? error.message : "Jadwal gagal dinonaktifkan.");
    },
  });

  const isPending = saveMutation.isPending || disableMutation.isPending;

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={`Jadwal ${dayLabel}`}
      description={`${className}. Jam memakai zona waktu Asia/Jakarta.`}
    >
      <form
        className="form-grid"
        onSubmit={handleSubmit((values) => {
          setServerError(null);
          saveMutation.mutate(values);
        })}
      >
        <div className="form-field">
          <label className="field-label" htmlFor="check-in-start">Mulai masuk</label>
          <input id="check-in-start" type="time" {...register("check_in_start")} aria-invalid={Boolean(errors.check_in_start)} />
          {errors.check_in_start ? <span className="field-error">{errors.check_in_start.message}</span> : null}
        </div>
        <div className="form-field">
          <label className="field-label" htmlFor="on-time-until">Batas tepat waktu</label>
          <input id="on-time-until" type="time" {...register("on_time_until")} aria-invalid={Boolean(errors.on_time_until)} />
          {errors.on_time_until ? <span className="field-error">{errors.on_time_until.message}</span> : null}
        </div>
        <div className="form-field">
          <label className="field-label" htmlFor="late-grace">Toleransi (menit)</label>
          <input id="late-grace" type="number" min={0} max={180} {...register("late_grace_minutes")} aria-invalid={Boolean(errors.late_grace_minutes)} />
          {errors.late_grace_minutes ? <span className="field-error">{errors.late_grace_minutes.message}</span> : null}
        </div>
        <div className="form-field">
          <label className="field-label" htmlFor="check-in-end">Batas akhir masuk</label>
          <input id="check-in-end" type="time" {...register("check_in_end")} aria-invalid={Boolean(errors.check_in_end)} />
          {errors.check_in_end ? <span className="field-error">{errors.check_in_end.message}</span> : null}
        </div>
        <div className="form-field">
          <label className="field-label" htmlFor="check-out-start">Mulai pulang</label>
          <input id="check-out-start" type="time" {...register("check_out_start")} aria-invalid={Boolean(errors.check_out_start)} />
          {errors.check_out_start ? <span className="field-error">{errors.check_out_start.message}</span> : null}
        </div>
        <div className="form-field">
          <label className="field-label" htmlFor="check-out-end">Akhir pulang</label>
          <input id="check-out-end" type="time" {...register("check_out_end")} aria-invalid={Boolean(errors.check_out_end)} />
          {errors.check_out_end ? <span className="field-error">{errors.check_out_end.message}</span> : null}
        </div>
        {serverError ? <p className="alert-error form-field-full" role="alert">{serverError}</p> : null}
        <div className="modal-actions form-field-full">
          {existing ? (
            <button
              type="button"
              className="button-danger"
              onClick={() => {
                setServerError(null);
                disableMutation.mutate();
              }}
              disabled={isPending}
            >
              Nonaktifkan jadwal
            </button>
          ) : null}
          <button type="button" className="button-quiet" onClick={onClose} disabled={isPending}>Batal</button>
          <button type="submit" className="button-primary" disabled={isPending}>
            {saveMutation.isPending ? "Menyimpan..." : "Simpan jadwal"}
          </button>
        </div>
      </form>
    </Modal>
  );
}


