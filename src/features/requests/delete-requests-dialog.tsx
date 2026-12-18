import { useId, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { AlertTriangle, LoaderCircle, Trash2 } from "lucide-react";
import { Modal } from "../../components/ui/modal";
import { getSupabase } from "../../lib/supabase";
import { newUuid } from "../../lib/uuid";
import { formatReportDate } from "../reports/status";
import { deleteAttendanceRequestsRange, fetchRequestDeleteImpact } from "./queries";
import type {
  LeaveRequestStatus,
  LeaveRequestType,
} from "./queries";
import {
  DELETE_REQUESTS_PHRASE,
  deleteRequestsFormSchema,
  type DeleteRequestsFormValues,
  type LeaveRequestDeleteResult,
} from "./delete-requests-range";

const numberFormatter = new Intl.NumberFormat("id-ID");

const typeLabels: Record<string, string> = { izin: "Izin", sakit: "Sakit" };
const statusLabels: Record<string, string> = {
  pending: "Menunggu",
  approved: "Disetujui",
  rejected: "Ditolak",
};

type Props = {
  startDate: string;
  endDate: string;
  status: LeaveRequestStatus | "all";
  requestType: LeaveRequestType | "all";
  classId: string;
  className: string;
  onClose: () => void;
  onDeleted: (result: LeaveRequestDeleteResult) => void | Promise<void>;
};

export function DeleteRequestsDialog({
  startDate,
  endDate,
  status,
  requestType,
  classId,
  className,
  onClose,
  onDeleted,
}: Props) {
  const reasonId = useId();
  const confirmationId = useId();
  const [serverError, setServerError] = useState<string | null>(null);

  const impact = useQuery({
    queryKey: ["request-delete-impact", startDate, endDate, status, requestType, classId],
    queryFn: () =>
      fetchRequestDeleteImpact(startDate, endDate, { status, requestType, classId }),
    retry: false,
  });

  const statusFilterLabel = status === "all" ? "Semua status" : statusLabels[status] ?? status;
  const typeFilterLabel = requestType === "all" ? "Semua jenis" : typeLabels[requestType] ?? requestType;

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<DeleteRequestsFormValues>({
    resolver: zodResolver(deleteRequestsFormSchema),
    defaultValues: { reason: "", confirmation: "" },
  });

  const canDelete = Boolean(impact.data && impact.data.requests > 0);

  const typeBreakdown = Object.entries(impact.data?.by_type ?? {}).map(([type, total]) => ({
    key: type,
    label: typeLabels[type] ?? type,
    total,
  }));
  const statusBreakdown = Object.entries(impact.data?.by_status ?? {}).map(([status, total]) => ({
    key: status,
    label: statusLabels[status] ?? status,
    total,
  }));

  return (
    <Modal
      open
      onClose={onClose}
      title="Hapus riwayat pengajuan"
      description={`Rentang ${formatReportDate(startDate)} sampai ${formatReportDate(endDate)} · ${statusFilterLabel} · ${typeFilterLabel} · ${className}.`}
    >
      <form
        className="form-grid"
        onSubmit={handleSubmit(async (values) => {
          if (!canDelete) return;
          setServerError(null);
          try {
            const result = await deleteAttendanceRequestsRange({
              startDate,
              endDate,
              status,
              requestType,
              classId,
              reason: values.reason,
              confirmation: values.confirmation,
              idempotencyKey: newUuid(),
            });
            let cleanupFailed = false;
            const paths = result.attachment_paths ?? [];
            if (paths.length > 0) {
              const { error } = await getSupabase().storage
                .from("leave-attachments")
                .remove(paths);
              cleanupFailed = Boolean(error);
            }
            await onDeleted({ ...result, attachment_cleanup_failed: cleanupFailed });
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
              Pengajuan yang tanggal mulai atau selesainya bersinggungan dengan rentang ini dan
              cocok dengan filter ({statusFilterLabel}, {typeFilterLabel}, {className}) akan dihapus.
              Lampiran ikut dihapus. Catatan kehadiran, data siswa, dan akun tidak dihapus.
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
                  <dt>Riwayat pengajuan</dt>
                  <dd>{numberFormatter.format(impact.data.requests)}</dd>
                </div>
                <div>
                  <dt>Lampiran</dt>
                  <dd>{numberFormatter.format(impact.data.attachments)}</dd>
                </div>
                <div>
                  <dt>Siswa terdampak</dt>
                  <dd>{numberFormatter.format(impact.data.students)}</dd>
                </div>
                <div>
                  <dt>Menunggu review</dt>
                  <dd>{numberFormatter.format(impact.data.pending)}</dd>
                </div>
              </dl>

              {impact.data.requests === 0 ? (
                <p className="alert-warning" role="status">
                  <AlertTriangle size={16} aria-hidden="true" /> Tidak ada riwayat pengajuan pada
                  rentang tanggal dan filter ini.
                </p>
              ) : (
                <div className="delete-impact-breakdown">
                  {[...typeBreakdown, ...statusBreakdown].map((item) => (
                    <span key={item.key} className="delete-impact-chip">
                      {item.label} {numberFormatter.format(item.total)}
                    </span>
                  ))}
                </div>
              )}

              <p className="backup-hint">
                Data siswa, kelas, jadwal, kalender, catatan kehadiran, dan akun tidak ikut dihapus.
                Tautan kehadiran ke pengajuan yang dihapus akan dilepas.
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
            placeholder="Contoh: membersihkan riwayat pengajuan data uji coba"
            {...register("reason")}
            aria-invalid={Boolean(errors.reason)}
            disabled={isSubmitting}
          />
          {errors.reason ? <span className="field-error">{errors.reason.message}</span> : null}
        </div>

        <div className="form-field form-field-full">
          <label className="field-label" htmlFor={confirmationId}>
            Ketik <strong>{DELETE_REQUESTS_PHRASE}</strong> untuk melanjutkan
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
                ? `Hapus ${numberFormatter.format(impact.data.requests)} pengajuan`
                : "Hapus riwayat pengajuan"}
          </button>
        </div>
      </form>
    </Modal>
  );
}
