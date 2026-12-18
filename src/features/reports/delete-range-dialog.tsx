import { useId, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { AlertTriangle, LoaderCircle, Trash2 } from "lucide-react";
import { Modal } from "../../components/ui/modal";
import { newUuid } from "../../lib/uuid";
import { fetchAttendanceDeleteImpact, deleteAttendanceRange } from "./queries";
import {
  DELETE_ATTENDANCE_PHRASE,
  deleteAttendanceFormSchema,
  type AttendanceDeleteResult,
  type DeleteAttendanceFormValues,
} from "./delete-range";
import { STATUS_ORDER, formatLongDate, statusLabels } from "./status";

const numberFormatter = new Intl.NumberFormat("id-ID");

type Props = {
  startDate: string;
  endDate: string;
  classId: string;
  className: string;
  onClose: () => void;
  onDeleted: (result: AttendanceDeleteResult) => void | Promise<void>;
};

export function DeleteRangeDialog({
  startDate,
  endDate,
  classId,
  className,
  onClose,
  onDeleted,
}: Props) {
  const reasonId = useId();
  const confirmationId = useId();
  const [serverError, setServerError] = useState<string | null>(null);

  const impact = useQuery({
    queryKey: ["attendance-delete-impact", startDate, endDate, classId],
    queryFn: () => fetchAttendanceDeleteImpact(startDate, endDate, classId || undefined),
    retry: false,
  });

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<DeleteAttendanceFormValues>({
    resolver: zodResolver(deleteAttendanceFormSchema),
    defaultValues: { reason: "", confirmation: "" },
  });

  const canDelete = Boolean(impact.data && impact.data.attendance > 0);
  const breakdown = STATUS_ORDER.map((status) => ({
    status,
    label: statusLabels[status],
    total: impact.data?.by_status[status] ?? 0,
  })).filter((item) => item.total > 0);

  return (
    <Modal
      open
      onClose={onClose}
      title="Hapus data kehadiran"
      description={`Rentang ${formatLongDate(startDate)} sampai ${formatLongDate(endDate)} · ${className}.`}
    >
      <form
        className="form-grid"
        onSubmit={handleSubmit(async (values) => {
          if (!canDelete) return;
          setServerError(null);
          try {
            const result = await deleteAttendanceRange({
              startDate,
              endDate,
              ...(classId ? { classId } : {}),
              reason: values.reason,
              confirmation: values.confirmation,
              idempotencyKey: newUuid(),
            });
            await onDeleted(result);
          } catch (error) {
            setServerError(error instanceof Error ? error.message : "Penghapusan gagal diproses.");
          }
        })}
      >
        <div className="danger-dialog-warning form-field-full" role="note">
          <AlertTriangle size={18} aria-hidden="true" />
          <div>
            <p>Tindakan ini permanen dan tidak dapat dibatalkan.</p>
            <p>
              Catatan kehadiran dan riwayat scan {className === "Semua kelas" ? "untuk semua kelas" : `kelas ${className}`} pada
              rentang tanggal ini akan dihapus dari database. Data di luar rentang atau filter tidak
              tersentuh.
            </p>
          </div>
        </div>

        <div className="form-field form-field-full delete-impact" aria-live="polite">
          {impact.isLoading ? (
            <p className="class-impact-loading">
              <LoaderCircle size={15} className="spin" aria-hidden="true" /> Menghitung dampak
              penghapusan...
            </p>
          ) : impact.isError ? (
            <div className="alert-error" role="alert">
              <p>
                {impact.error instanceof Error
                  ? impact.error.message
                  : "Dampak penghapusan gagal dimuat."}
              </p>
              <button
                type="button"
                className="button-quiet button-compact"
                onClick={() => void impact.refetch()}
              >
                Coba lagi
              </button>
            </div>
          ) : impact.data ? (
            <>
              <dl className="delete-impact-grid">
                <div>
                  <dt>Catatan kehadiran</dt>
                  <dd>{numberFormatter.format(impact.data.attendance)}</dd>
                </div>
                <div>
                  <dt>Riwayat scan</dt>
                  <dd>{numberFormatter.format(impact.data.attendance_events)}</dd>
                </div>
                <div>
                  <dt>Siswa terdampak</dt>
                  <dd>{numberFormatter.format(impact.data.students)}</dd>
                </div>
                <div>
                  <dt>Kelas terdampak</dt>
                  <dd>{numberFormatter.format(impact.data.classes)}</dd>
                </div>
              </dl>

              {impact.data.attendance === 0 ? (
                <p className="alert-warning" role="status">
                  <AlertTriangle size={16} aria-hidden="true" /> Tidak ada catatan kehadiran pada
                  rentang tanggal ini.
                </p>
              ) : (
                <div className="delete-impact-breakdown" aria-label="Rincian status yang akan dihapus">
                  {breakdown.map((item) => (
                    <span key={item.status} className="delete-impact-chip">
                      {item.label} {numberFormatter.format(item.total)}
                    </span>
                  ))}
                </div>
              )}

              <p className="backup-hint">
                Data siswa, kelas, jadwal, kalender, pengajuan izin/sakit, akun, dan pengaturan
                sekolah tidak ikut dihapus.
              </p>
            </>
          ) : null}
        </div>

        <div className="form-field form-field-full">
          <label className="field-label" htmlFor={reasonId}>
            Alasan penghapusan
          </label>
          <textarea
            id={reasonId}
            rows={3}
            placeholder="Contoh: membersihkan data uji coba sebelum semester baru"
            {...register("reason")}
            aria-invalid={Boolean(errors.reason)}
            disabled={isSubmitting}
          />
          {errors.reason ? <span className="field-error">{errors.reason.message}</span> : null}
        </div>

        <div className="form-field form-field-full">
          <label className="field-label" htmlFor={confirmationId}>
            Ketik <strong>{DELETE_ATTENDANCE_PHRASE}</strong> untuk melanjutkan
          </label>
          <input
            id={confirmationId}
            autoComplete="off"
            autoCapitalize="characters"
            spellCheck={false}
            {...register("confirmation")}
            aria-invalid={Boolean(errors.confirmation)}
            disabled={isSubmitting}
          />
          {errors.confirmation ? (
            <span className="field-error">{errors.confirmation.message}</span>
          ) : null}
        </div>

        {serverError ? (
          <p className="alert-error form-field-full" role="alert">
            {serverError}
          </p>
        ) : null}

        <div className="modal-actions form-field-full">
          <button type="button" className="button-quiet" onClick={onClose} disabled={isSubmitting}>
            Batal
          </button>
          <button
            type="submit"
            className="button-danger"
            disabled={isSubmitting || !canDelete}
          >
            <Trash2 size={15} aria-hidden="true" />
            {isSubmitting
              ? "Menghapus..."
              : impact.data
                ? `Hapus ${numberFormatter.format(impact.data.attendance)} catatan`
                : "Hapus data kehadiran"}
          </button>
        </div>
      </form>
    </Modal>
  );
}
