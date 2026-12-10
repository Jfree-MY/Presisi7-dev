import { useEffect, useState, type FormEvent } from "react";
import { Modal } from "../../components/ui/modal";
import { getSupabase } from "../../lib/supabase";
import { unwrapRpc } from "../../lib/rpc";
import { newUuid } from "../../lib/uuid";
import type { ClassRow, StaffRow } from "./queries";

type Props = {
  open: boolean;
  classRow: ClassRow | null;
  staff: StaffRow[];
  classes: ClassRow[];
  onClose: () => void;
  onSaved: (message: string) => void;
};

export function ClassEditDialog({ open, classRow, staff, classes, onClose, onSaved }: Props) {
  const [name, setName] = useState("");
  const [homeroomId, setHomeroomId] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    if (!open || !classRow) return;
    setName(classRow.name);
    setHomeroomId(classRow.homeroom_teacher_id ?? "");
    setError(null);
    setIsSaving(false);
  }, [open, classRow]);

  if (!classRow) return null;

  const assignedTeacherIds = new Set(
    classes
      .filter((item) => item.id !== classRow.id)
      .map((item) => item.homeroom_teacher_id)
      .filter((id): id is string => Boolean(id)),
  );
  const availableStaff = staff.filter((person) => !assignedTeacherIds.has(person.id));

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    const trimmed = name.trim();
    if (trimmed.length < 1 || trimmed.length > 80) {
      setError("Nama kelas harus 1-80 karakter.");
      return;
    }

    setIsSaving(true);
    setError(null);
    try {
      const { data, error: rpcError } = await getSupabase().rpc("rpc_update_class", {
        p_class_id: classRow.id,
        p_name: trimmed,
        ...(homeroomId ? { p_homeroom_teacher_id: homeroomId } : {}),
        p_idempotency_key: newUuid(),
      });
      if (rpcError) throw rpcError;
      unwrapRpc<{ id: string }>(data);
      onSaved(`Kelas ${trimmed} diperbarui.`);
      onClose();
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : "Kelas gagal diperbarui.");
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Ubah kelas"
      description="Perbarui nama kelas dan wali kelas."
    >
      <form className="form-grid" onSubmit={handleSubmit}>
        <div className="form-field form-field-full">
          <label className="field-label" htmlFor="edit-class-name">Nama kelas</label>
          <input
            id="edit-class-name"
            value={name}
            onChange={(event) => setName(event.target.value)}
            disabled={isSaving}
          />
        </div>
        <div className="form-field form-field-full">
          <label className="field-label" htmlFor="edit-class-wali">Wali kelas</label>
          <select
            id="edit-class-wali"
            value={homeroomId}
            onChange={(event) => setHomeroomId(event.target.value)}
            disabled={isSaving}
          >
            <option value="">Tanpa wali kelas</option>
            {availableStaff.map((person) => (
              <option key={person.id} value={person.id}>{person.full_name}</option>
            ))}
          </select>
          {staff.length > 0 && availableStaff.length === 0 ? (
            <span className="field-hint">
              Semua wali kelas sudah terdata pada kelas lain di tahun ajaran ini.
            </span>
          ) : null}
        </div>
        {error ? <p className="alert-error form-field-full" role="alert">{error}</p> : null}
        <div className="modal-actions form-field-full">
          <button type="button" className="button-quiet" onClick={onClose} disabled={isSaving}>Batal</button>
          <button type="submit" className="button-primary" disabled={isSaving}>
            {isSaving ? "Menyimpan..." : "Simpan perubahan"}
          </button>
        </div>
      </form>
    </Modal>
  );
}
