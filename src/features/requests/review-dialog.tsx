import { useEffect, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, Paperclip, XCircle } from "lucide-react";
import { Modal } from "../../components/ui/modal";
import { getSupabase } from "../../lib/supabase";
import { unwrapRpc } from "../../lib/rpc";
import { newUuid } from "../../lib/uuid";
import type { LeaveRequestRow } from "./queries";
import { describeDayPart } from "./queries";
import { lateArrivalNote, PENDING_LATE_ARRIVAL_NOTE } from "./late-arrival";

export type ReviewDecision = "approved" | "rejected" | "verified";

type Props = {
  open: boolean;
  request: LeaveRequestRow | null;
  decision: ReviewDecision;
  onClose: () => void;
  onSaved: (message: string) => void;
};

const dateFormatter = new Intl.DateTimeFormat("id-ID", {
  day: "numeric",
  month: "long",
  year: "numeric",
  timeZone: "UTC",
});

function formatDate(value: string): string {
  return dateFormatter.format(new Date(`${value}T00:00:00Z`));
}

export function ReviewDialog({ open, request, decision, onClose, onSaved }: Props) {
  const queryClient = useQueryClient();
  const [notes, setNotes] = useState("");
  const [serverError, setServerError] = useState<string | null>(null);
  const [attachmentUrl, setAttachmentUrl] = useState<string | null>(null);
  const [attachmentError, setAttachmentError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setNotes("");
    setServerError(null);
    setAttachmentUrl(null);
    setAttachmentError(null);
  }, [open, request?.request_id]);

  useEffect(() => {
    if (!open || !request?.attachment_path) return;
    let active = true;
    void getSupabase()
      .storage.from("leave-attachments")
      .createSignedUrl(request.attachment_path, 60 * 10)
      .then(({ data, error }) => {
        if (!active) return;
        if (error || !data?.signedUrl) {
          setAttachmentError("Lampiran tidak dapat dibuka.");
          return;
        }
        setAttachmentUrl(data.signedUrl);
      });
    return () => {
      active = false;
    };
  }, [open, request?.attachment_path]);

  const mutation = useMutation({
    mutationFn: async () => {
      if (!request) throw new Error("Pengajuan tidak ditemukan.");
      const trimmed = notes.trim();
      if (trimmed.length > 0 && trimmed.length < 5) {
        throw new Error("Catatan review minimal 5 karakter atau kosongkan.");
      }
      const { data, error } = decision === "verified"
        ? await getSupabase().rpc("rpc_verify_attendance_request", {
            p_request_id: request.request_id,
            ...(trimmed ? { p_notes: trimmed } : {}),
            p_idempotency_key: newUuid(),
          })
        : await getSupabase().rpc("rpc_review_attendance_request", {
            p_request_id: request.request_id,
            p_decision: decision,
            ...(trimmed ? { p_review_notes: trimmed } : {}),
            p_idempotency_key: newUuid(),
          });
      if (error) throw error;
      return unwrapRpc<{ applied_count?: number; skipped_count?: number; pending_count?: number }>(data);
    },
    onSuccess: async (result) => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["leave-requests"] }),
        queryClient.invalidateQueries({ queryKey: ["dashboard-summary"] }),
        queryClient.invalidateQueries({ queryKey: ["dashboard-trend"] }),
        queryClient.invalidateQueries({ queryKey: ["dashboard-pending-requests"] }),
        queryClient.invalidateQueries({ queryKey: ["attendance-daily"] }),
        queryClient.invalidateQueries({ queryKey: ["attendance-monthly"] }),
        queryClient.invalidateQueries({ queryKey: ["attendance-summary"] }),
        queryClient.invalidateQueries({ queryKey: ["attendance-recap"] }),
        queryClient.invalidateQueries({ queryKey: ["portal-attendance"] }),
        queryClient.invalidateQueries({ queryKey: ["portal-today"] }),
      ]);
      if (decision === "approved") {
        if (request?.day_part === "late_arrival") {
          onSaved("Pengajuan izin datang terlambat disetujui.");
        } else if (request && request.day_part !== "full_day") {
          const pending = (result.pending_count ?? 0) > 0
            ? " Siswa tetap discan sesuai jam yang disetujui."
            : "";
          onSaved(`Pengajuan setengah hari disetujui.${pending}`);
        } else {
          const skipped = (result.skipped_count ?? 0) > 0 ? `, ${result.skipped_count} tanggal dilewati` : "";
          onSaved(`${result.applied_count ?? 0} tanggal kehadiran diperbarui${skipped}.`);
        }
      } else if (decision === "verified") {
        onSaved("Pengajuan diverifikasi dan diteruskan ke TU/Admin.");
      } else {
        onSaved("Pengajuan ditolak.");
      }
      onClose();
    },
    onError: (error) => {
      setServerError(error instanceof Error ? error.message : "Review gagal disimpan.");
    },
  });

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={
        decision === "verified"
          ? "Verifikasi pengajuan"
          : decision === "approved"
            ? "Setujui pengajuan"
            : "Tolak pengajuan"
      }
      description={
        decision === "verified"
          ? request?.day_part === "late_arrival"
            ? `Pengajuan diteruskan ke TU/Admin untuk keputusan akhir. Selama belum disetujui, laporan menampilkan belum dicatat dengan keterangan ${PENDING_LATE_ARRIVAL_NOTE}.`
            : "Pengajuan akan diteruskan ke TU/Admin untuk keputusan akhir. Verifikasi tidak mengubah catatan kehadiran."
          : decision === "approved"
            ? request?.day_part === "late_arrival"
              ? `Izin datang terlambat disetujui. Laporan mencatat Terlambat dengan keterangan "${lateArrivalNote(request.partial_at)}". Siswa harus scan masuk sampai batas itu; bila tidak, tercatat alpa, dan bila sudah scan masuk tetapi tidak scan pulang, tercatat bolos.`
              : request?.day_part === "early_leave"
                ? "Izin pulang lebih awal disetujui. Scan pulang diterima mulai jam yang disetujui dan status hadir tidak diubah."
                : "Tanggal yang disetujui akan dicatat sebagai izin atau sakit. Kehadiran hadir dapat ditimpa bila pengajuan dibuat pada jam sekolah pada tanggal yang sama."
            : "Pengajuan ditolak tanpa mengubah catatan kehadiran."
      }
    >
      {request ? (
        <div className="review-body">
          <dl className="review-summary">
            <div>
              <dt>Siswa</dt>
              <dd>{request.student_name} · {request.class_name}</dd>
            </div>
            <div>
              <dt>Jenis</dt>
              <dd>{request.request_type === "izin" ? "Izin" : "Sakit"}</dd>
            </div>
            <div>
              <dt>Tanggal</dt>
              <dd>
                {formatDate(request.start_date)}
                {request.end_date !== request.start_date ? ` – ${formatDate(request.end_date)}` : ""}
                {request.day_part !== "full_day" ? (
                  <span className="review-scope">{describeDayPart(request.day_part, request.partial_at)}</span>
                ) : null}
              </dd>
            </div>
            <div>
              <dt>Alasan</dt>
              <dd>{request.reason}</dd>
            </div>
          </dl>

          {request.has_attachment ? (
            attachmentUrl ? (
              <a className="text-link" href={attachmentUrl} target="_blank" rel="noreferrer">
                <Paperclip size={15} aria-hidden="true" /> Buka lampiran
              </a>
            ) : attachmentError ? (
              <p className="field-error">{attachmentError}</p>
            ) : (
              <p className="muted">Menyiapkan lampiran...</p>
            )
          ) : null}

          <div className="form-field">
            <label className="field-label" htmlFor="review-notes">
              {decision === "verified" ? "Catatan verifikasi (opsional)" : "Catatan review (opsional)"}
            </label>
            <textarea
              id="review-notes"
              value={notes}
              onChange={(event) => setNotes(event.target.value)}
              placeholder={
                decision === "verified"
                  ? "Contoh: surat dicek, siswa memang izin"
                  : decision === "approved"
                    ? "Contoh: disetujui, surat sudah dicek"
                    : "Contoh: surat keterangan tidak lengkap"
              }
            />
          </div>

          {serverError ? <p className="alert-error" role="alert">{serverError}</p> : null}

          <div className="modal-actions">
            <button type="button" className="button-quiet" onClick={onClose} disabled={mutation.isPending}>
              Batal
            </button>
            <button
              type="button"
              className={decision === "rejected" ? "button-danger" : "button-primary"}
              disabled={mutation.isPending}
              onClick={() => {
                setServerError(null);
                mutation.mutate();
              }}
            >
              {decision === "verified" ? (
                <><CheckCircle2 size={16} aria-hidden="true" /> {mutation.isPending ? "Menyimpan..." : "Verifikasi"}</>
              ) : decision === "approved" ? (
                <><CheckCircle2 size={16} aria-hidden="true" /> {mutation.isPending ? "Menyimpan..." : "Setujui"}</>
              ) : (
                <><XCircle size={16} aria-hidden="true" /> {mutation.isPending ? "Menyimpan..." : "Tolak"}</>
              )}
            </button>
          </div>
        </div>
      ) : null}
    </Modal>
  );
}
