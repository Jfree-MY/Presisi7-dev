import { useEffect, useState } from "react";
import { FileDown } from "lucide-react";
import { Modal } from "../../components/ui/modal";

type ClassOption = {
  id: string;
  name: string;
};

type Props = {
  open: boolean;
  onClose: () => void;
  classes: ClassOption[];
  initialClassId: string | null;
  onConfirm: (classId: string, className: string) => Promise<void>;
};

export function ClassPrintDialog({ open, onClose, classes, initialClassId, onConfirm }: Props) {
  const [classId, setClassId] = useState(initialClassId ?? classes[0]?.id ?? "");
  const [isPending, setIsPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setClassId(initialClassId ?? classes[0]?.id ?? "");
    setError(null);
    setIsPending(false);
  }, [open, initialClassId, classes]);

  const selected = classes.find((item) => item.id === classId) ?? null;

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Cetak kartu semua siswa per kelas"
      description="Hanya kartu yang sudah terbit yang dicetak. Tidak ada token baru yang dibuat; siswa tanpa kartu dilewati."
    >
      <div className="import-body">
        <div className="form-field">
          <label className="field-label" htmlFor="print-class">Kelas</label>
          <select
            id="print-class"
            value={classId}
            onChange={(event) => setClassId(event.target.value)}
            disabled={isPending}
          >
            {classes.map((item) => (
              <option key={item.id} value={item.id}>{item.name}</option>
            ))}
          </select>
        </div>

        <p className="alert-warning" role="status">
          PDF memakai ukuran A4, 10 kartu per halaman. Setelah selesai, cetak atau unduh sebelum dialog kartu ditutup.
        </p>

        {error ? <p className="alert-error" role="alert">{error}</p> : null}

        <div className="modal-actions">
          <button type="button" className="button-quiet" onClick={onClose} disabled={isPending}>Batal</button>
          <button
            type="button"
            className="button-primary"
            disabled={isPending || !selected}
            onClick={async () => {
              if (!selected) return;
              setError(null);
              setIsPending(true);
              try {
                await onConfirm(selected.id, selected.name);
                onClose();
              } catch (confirmError) {
                setError(confirmError instanceof Error ? confirmError.message : "Kartu kelas gagal dibuat.");
              } finally {
                setIsPending(false);
              }
            }}
          >
            <FileDown size={15} aria-hidden="true" />
            {isPending ? "Menyiapkan..." : "Siapkan kartu"}
          </button>
        </div>
      </div>
    </Modal>
  );
}
