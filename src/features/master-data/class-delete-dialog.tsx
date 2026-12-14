import { useEffect, useId, useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { useQuery } from "@tanstack/react-query";
import { AlertTriangle, LoaderCircle } from "lucide-react";
import { Modal } from "../../components/ui/modal";
import { getSupabase } from "../../lib/supabase";
import { unwrapRpc } from "../../lib/rpc";

const schema = z.object({
  reason: z.string().trim().min(5, "Alasan minimal 5 karakter.").max(300, "Maksimal 300 karakter."),
});

type Values = z.infer<typeof schema>;

export type ClassDeleteImpact = {
  class_id: string;
  class_name: string;
  students: number;
  schedules: number;
  attendance: number;
  attendance_events: number;
  calendar_entries: number;
};

type Props = {
  open: boolean;
  onClose: () => void;
  target: { id: string; name: string } | null;
  onConfirm: (reason: string) => Promise<void>;
};

const numberFormatter = new Intl.NumberFormat("id-ID");

function ImpactRow({ label, value }: { label: string; value: number }) {
  return (
    <div className="class-impact-row">
      <dt>{label}</dt>
      <dd>{numberFormatter.format(value)}</dd>
    </div>
  );
}

export function ClassDeleteDialog({ open, onClose, target, onConfirm }: Props) {
  const reasonId = useId();
  const [serverError, setServerError] = useState<string | null>(null);
  const [isPending, setIsPending] = useState(false);
  const { register, handleSubmit, reset, formState: { errors } } = useForm<Values>({
    resolver: zodResolver(schema),
    defaultValues: { reason: "" },
  });

  const impact = useQuery({
    queryKey: ["class-delete-impact", target?.id ?? "none"],
    enabled: open && target !== null,
    queryFn: async (): Promise<ClassDeleteImpact> => {
      const { data, error } = await getSupabase().rpc("rpc_class_delete_impact", {
        p_class_id: target!.id,
      });
      if (error) throw error;
      return unwrapRpc<ClassDeleteImpact>(data);
    },
  });

  useEffect(() => {
    if (open) {
      setServerError(null);
      setIsPending(false);
      reset({ reason: "" });
    }
  }, [open, reset]);

  const data = impact.data;
  const hasDependents = Boolean(
    data && (data.students || data.schedules || data.attendance || data.attendance_events || data.calendar_entries),
  );

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={`Hapus kelas ${target?.name ?? ""}`.trim()}
      description="Kelas dan data turunannya dihapus permanen. Data siswa tetap disimpan."
    >
      <form
        className="form-grid"
        onSubmit={handleSubmit(async (values) => {
          setServerError(null);
          setIsPending(true);
          try {
            await onConfirm(values.reason);
            onClose();
          } catch (error) {
            setServerError(error instanceof Error ? error.message : "Penghapusan kelas gagal.");
          } finally {
            setIsPending(false);
          }
        })}
      >
        <div className="class-impact form-field-full">
          {impact.isLoading ? (
            <p className="class-impact-loading" role="status">
              <LoaderCircle size={15} aria-hidden="true" className="spin" />
              Menghitung data yang terhubung ke kelas ini...
            </p>
          ) : null}

          {impact.isError ? (
            <div className="alert-error" role="alert">
              <p>Dampak penghapusan gagal dihitung.</p>
              <button type="button" className="button-quiet button-compact" onClick={() => void impact.refetch()}>
                Coba lagi
              </button>
            </div>
          ) : null}

          {data ? (
            <>
              <p className="class-impact-title">
                {hasDependents
                  ? "Data berikut ikut terhapus karena terhubung ke kelas ini:"
                  : "Kelas ini belum dipakai siswa, jadwal, atau riwayat kehadiran."}
              </p>
              {hasDependents ? (
                <dl className="class-impact-list">
                  <ImpactRow label="Siswa terdaftar" value={data.students} />
                  <ImpactRow label="Jadwal kelas" value={data.schedules} />
                  <ImpactRow label="Catatan kehadiran" value={data.attendance} />
                  <ImpactRow label="Riwayat scan" value={data.attendance_events} />
                  <ImpactRow label="Entri kalender khusus" value={data.calendar_entries} />
                </dl>
              ) : null}
              <p className="class-impact-note">
                <AlertTriangle size={15} aria-hidden="true" />
                {hasDependents
                  ? "Data siswa tidak dihapus, tetapi siswa tidak lagi punya kelas pada tahun ajaran ini. Tindakan ini tidak dapat dibatalkan."
                  : "Penghapusan tidak dapat dibatalkan."}
              </p>
            </>
          ) : null}
        </div>

        <div className="form-field form-field-full">
          <label className="field-label" htmlFor={reasonId}>Alasan</label>
          <textarea
            id={reasonId}
            rows={3}
            placeholder="Contoh: kelas duplikat, salah input tahun ajaran"
            {...register("reason")}
            aria-invalid={Boolean(errors.reason)}
            disabled={isPending}
          />
          {errors.reason ? <span className="field-error">{errors.reason.message}</span> : null}
        </div>
        {serverError ? <p className="alert-error form-field-full" role="alert">{serverError}</p> : null}
        <div className="modal-actions form-field-full">
          <button type="button" className="button-quiet" onClick={onClose} disabled={isPending}>Batal</button>
          <button type="submit" className="button-danger" disabled={isPending || impact.isLoading}>
            {isPending ? "Menghapus..." : "Hapus kelas"}
          </button>
        </div>
      </form>
    </Modal>
  );
}
