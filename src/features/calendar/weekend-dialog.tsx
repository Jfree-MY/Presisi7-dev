import { newUuid } from "../../lib/uuid";
import { useEffect, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Modal } from "../../components/ui/modal";
import { getSupabase } from "../../lib/supabase";
import { unwrapRpc } from "../../lib/rpc";

type Props = {
  open: boolean;
  onClose: () => void;
  onSaved: (message: string) => void;
  academicYearId: string | null;
  academicYearName: string | null;
};

export function WeekendDialog({ open, onClose, onSaved, academicYearId, academicYearName }: Props) {
  const queryClient = useQueryClient();
  const [includeSaturday, setIncludeSaturday] = useState(true);
  const [includeSunday, setIncludeSunday] = useState(true);
  const [serverError, setServerError] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setIncludeSaturday(true);
      setIncludeSunday(true);
      setServerError(null);
    }
  }, [open]);

  const generateMutation = useMutation({
    mutationFn: async () => {
      if (!academicYearId) throw new Error("Tahun ajaran aktif belum tersedia.");
      const { data, error } = await getSupabase().rpc("rpc_generate_weekend_holidays", {
        p_academic_year_id: academicYearId,
        p_include_saturday: includeSaturday,
        p_include_sunday: includeSunday,
        p_idempotency_key: newUuid(),
      });
      if (error) throw error;
      return unwrapRpc<{ inserted_count: number }>(data);
    },
    onSuccess: async (result) => {
      await queryClient.invalidateQueries({ queryKey: ["calendar"] });
      onSaved(`${result.inserted_count} hari libur akhir pekan ditambahkan.`);
      onClose();
    },
    onError: (error) => {
      setServerError(error instanceof Error ? error.message : "Libur akhir pekan gagal dibuat.");
    },
  });

  const removeMutation = useMutation({
    mutationFn: async () => {
      if (!academicYearId) throw new Error("Tahun ajaran aktif belum tersedia.");
      const { data, error } = await getSupabase().rpc("rpc_remove_weekend_holidays", {
        p_academic_year_id: academicYearId,
        p_idempotency_key: newUuid(),
      });
      if (error) throw error;
      return unwrapRpc<{ deleted_count: number }>(data);
    },
    onSuccess: async (result) => {
      await queryClient.invalidateQueries({ queryKey: ["calendar"] });
      onSaved(`${result.deleted_count} libur akhir pekan dihapus.`);
      onClose();
    },
    onError: (error) => {
      setServerError(error instanceof Error ? error.message : "Libur akhir pekan gagal dihapus.");
    },
  });

  const isPending = generateMutation.isPending || removeMutation.isPending;

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Libur akhir pekan otomatis"
      description={
        academicYearName
          ? `Terapkan Sabtu dan/atau Minggu sebagai libur untuk ${academicYearName}. Tanggal yang sudah punya entri lain akan dilewati.`
          : "Tahun ajaran aktif belum tersedia."
      }
    >
      <div className="import-body">
        <label className="form-check">
          <input
            type="checkbox"
            checked={includeSaturday}
            onChange={(event) => setIncludeSaturday(event.target.checked)}
            disabled={isPending}
          />
          <span>Sabtu</span>
        </label>
        <label className="form-check">
          <input
            type="checkbox"
            checked={includeSunday}
            onChange={(event) => setIncludeSunday(event.target.checked)}
            disabled={isPending}
          />
          <span>Minggu</span>
        </label>

        <p className="field-hint">
          Jika sekolah punya kelas Sabtu, jangan pilih Sabtu atau hapus entri Sabtu tertentu setelah dibuat.
          Libur custom tetap menimpa hari lain.
        </p>

        {serverError ? <p className="alert-error" role="alert">{serverError}</p> : null}

        <div className="modal-actions">
          <button
            type="button"
            className="button-danger"
            onClick={() => {
              setServerError(null);
              removeMutation.mutate();
            }}
            disabled={isPending || !academicYearId}
          >
            Hapus libur akhir pekan
          </button>
          <button type="button" className="button-quiet" onClick={onClose} disabled={isPending}>Batal</button>
          <button
            type="button"
            className="button-primary"
            onClick={() => {
              setServerError(null);
              generateMutation.mutate();
            }}
            disabled={isPending || !academicYearId || (!includeSaturday && !includeSunday)}
          >
            {generateMutation.isPending ? "Menerapkan..." : "Terapkan"}
          </button>
        </div>
      </div>
    </Modal>
  );
}

