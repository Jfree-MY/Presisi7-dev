import { useEffect, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, ClipboardEdit } from "lucide-react";
import { Modal } from "../../components/ui/modal";
import { getSupabase } from "../../lib/supabase";
import { unwrapRpc } from "../../lib/rpc";
import { newUuid } from "../../lib/uuid";
import type { AppRole } from "../master-data/queries";
import {
  availableAttendanceStatuses,
  initialAttendanceStatus,
  isPiketBlocked,
  toJakartaTimestamp,
  validateManualAttendance,
} from "./manual-attendance";
import {
  formatLongDate,
  jakartaToday,
  statusLabels,
} from "./status";
import type { AttendanceStatus, DailyReportRow } from "./queries";

type Props = {
  open: boolean;
  row: DailyReportRow | null;
  date: string;
  role: AppRole;
  onClose: () => void;
  onSaved: (message: string) => void;
};

export function ManualAttendanceDialog({ open, row, date, role, onClose, onSaved }: Props) {
  const queryClient = useQueryClient();
  const isPiket = role === "petugas_piket";
  const today = jakartaToday();
  const isToday = date === today;

  const [status, setStatus] = useState<AttendanceStatus>("hadir");
  const [checkIn, setCheckIn] = useState("");
  const [checkOut, setCheckOut] = useState("");
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setStatus(initialAttendanceStatus(role, row?.status ?? null));
    setCheckIn(row?.check_in?.slice(0, 5) ?? "");
    setCheckOut(row?.check_out?.slice(0, 5) ?? "");
    setReason("");
    setError(null);
  }, [open, role, row?.student_id, row?.status, row?.check_in, row?.check_out]);

  const statusOptions = availableAttendanceStatuses(role);
  const isPresent = status === "hadir" || status === "terlambat";
  const piketBlocked = isPiketBlocked(role, date, today, row?.status ?? null);

  const mutation = useMutation({
    mutationFn: async () => {
      if (!row) throw new Error("Siswa tidak ditemukan.");
      const validationError = validateManualAttendance({
        date,
        today,
        status,
        checkIn,
        checkOut,
        reason,
      });
      if (validationError) throw new Error(validationError);
      const checkInAt = isPresent ? toJakartaTimestamp(date, checkIn) : undefined;
      const checkOutAt = isPresent ? toJakartaTimestamp(date, checkOut) : undefined;
      const { data, error: rpcError } = await getSupabase().rpc("rpc_manual_or_correct_attendance", {
        p_student_id: row.student_id,
        p_attendance_date: date,
        p_status: status,
        p_reason: reason.trim(),
        ...(checkInAt ? { p_check_in_at: checkInAt } : {}),
        ...(checkOutAt ? { p_check_out_at: checkOutAt } : {}),
        p_idempotency_key: newUuid(),
      });
      if (rpcError) throw rpcError;
      return unwrapRpc<{ event_type: string; student_name: string; status: string }>(data);
    },
    onSuccess: async (result) => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["attendance-daily"] }),
        queryClient.invalidateQueries({ queryKey: ["attendance-monthly"] }),
        queryClient.invalidateQueries({ queryKey: ["attendance-summary"] }),
        queryClient.invalidateQueries({ queryKey: ["attendance-recap"] }),
        queryClient.invalidateQueries({ queryKey: ["dashboard-summary"] }),
        queryClient.invalidateQueries({ queryKey: ["dashboard-trend"] }),
        queryClient.invalidateQueries({ queryKey: ["portal-attendance"] }),
        queryClient.invalidateQueries({ queryKey: ["portal-today"] }),
        queryClient.invalidateQueries({ queryKey: ["audit-logs"] }),
      ]);
      const verb = result.event_type === "manual_entry" ? "dicatat" : "dikoreksi";
      onSaved(`${result.student_name} ${verb} sebagai ${statusLabels[status]}.`);
      onClose();
    },
    onError: (mutationError) => {
      setError(mutationError instanceof Error ? mutationError.message : "Penyimpanan gagal.");
    },
  });

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={row?.status ? "Koreksi kehadiran" : "Input kehadiran manual"}
      description={`${formatLongDate(date)}${isPiket ? " · akses petugas piket" : ""}`}
    >
      {row ? (
        <div className="review-body">
          <dl className="review-summary">
            <div>
              <dt>Siswa</dt>
              <dd>{row.student_name}</dd>
            </div>
            <div>
              <dt>Kelas / NIS</dt>
              <dd>{row.class_name} · {row.nis}</dd>
            </div>
            <div>
              <dt>Status saat ini</dt>
              <dd>{row.status ? statusLabels[row.status] : "Belum dicatat"}</dd>
            </div>
            <div>
              <dt>Waktu tercatat</dt>
              <dd>
                {row.check_in || "-"} sampai {row.check_out || "-"}
              </dd>
            </div>
          </dl>

          {piketBlocked ? (
            <p className="alert-warning" role="status">
              <AlertTriangle size={16} aria-hidden="true" />
              {!isToday
                ? "Petugas piket hanya dapat mengoreksi kehadiran hari ini. Hubungi Admin atau Staff TU untuk tanggal lain."
                : "Petugas piket hanya dapat membuat catatan hadir/terlambat atau mengubah hadir/terlambat menjadi bolos."}
            </p>
          ) : null}

          <div className="form-grid">
            <div className="form-field">
              <label className="field-label" htmlFor="manual-status">Status baru</label>
              <select
                id="manual-status"
                value={status}
                onChange={(event) => setStatus(event.target.value as AttendanceStatus)}
                disabled={mutation.isPending || piketBlocked}
              >
                {statusOptions.map((option) => (
                  <option key={option} value={option}>{statusLabels[option]}</option>
                ))}
              </select>
            </div>

            {isPresent ? (
              <>
                <div className="form-field">
                  <label className="field-label" htmlFor="manual-check-in">Waktu masuk</label>
                  <input
                    id="manual-check-in"
                    type="time"
                    value={checkIn}
                    onChange={(event) => setCheckIn(event.target.value)}
                    disabled={mutation.isPending || piketBlocked}
                  />
                  <span className="field-hint">
                    {isToday ? "Kosongkan untuk memakai waktu sekarang." : "Wajib diisi untuk tanggal lampau."}
                  </span>
                </div>
                <div className="form-field">
                  <label className="field-label" htmlFor="manual-check-out">Waktu pulang (opsional)</label>
                  <input
                    id="manual-check-out"
                    type="time"
                    value={checkOut}
                    onChange={(event) => setCheckOut(event.target.value)}
                    disabled={mutation.isPending || piketBlocked}
                  />
                </div>
              </>
            ) : null}

            <div className="form-field form-field-full">
              <label className="field-label" htmlFor="manual-reason">Alasan perubahan</label>
              <textarea
                id="manual-reason"
                value={reason}
                onChange={(event) => setReason(event.target.value)}
                placeholder="Contoh: siswa menyerahkan surat dokter, scan gagal, atau koreksi data"
                maxLength={500}
                disabled={mutation.isPending || piketBlocked}
              />
              <span className="field-hint">Minimal 5 karakter. Alasan tercatat di audit.</span>
            </div>
          </div>

          {error ? <p className="alert-error" role="alert">{error}</p> : null}

          <div className="modal-actions">
            <button type="button" className="button-quiet" onClick={onClose} disabled={mutation.isPending}>
              Batal
            </button>
            <button
              type="button"
              className="button-primary"
              disabled={mutation.isPending || piketBlocked}
              onClick={() => {
                setError(null);
                mutation.mutate();
              }}
            >
              <ClipboardEdit size={16} aria-hidden="true" />
              {mutation.isPending ? "Menyimpan..." : "Simpan perubahan"}
            </button>
          </div>
        </div>
      ) : null}
    </Modal>
  );
}
