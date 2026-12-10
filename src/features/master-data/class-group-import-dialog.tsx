import { useEffect, useState } from "react";
import { AlertTriangle, Download, FileSpreadsheet, Upload } from "lucide-react";
import { Modal } from "../../components/ui/modal";
import { getSupabase } from "../../lib/supabase";
import { unwrapRpc } from "../../lib/rpc";
import { newUuid } from "../../lib/uuid";
import { downloadClassGroupTemplate, readSpreadsheet } from "../../lib/xlsx";
import type { ClassRow } from "./queries";

type Props = {
  open: boolean;
  onClose: () => void;
  classes: ClassRow[];
  activeYearId: string;
  defaultClassId?: string | undefined;
  onImported: (message: string, missing: string[]) => void;
};

type StudentRef = { id: string; nis: string };

const MAX_NIS = 500;

export function ClassGroupImportDialog({
  open,
  onClose,
  classes,
  activeYearId,
  defaultClassId,
  onImported,
}: Props) {
  const [classId, setClassId] = useState("");
  const [nisList, setNisList] = useState<string[]>([]);
  const [fileName, setFileName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [isRunning, setIsRunning] = useState(false);
  const [missing, setMissing] = useState<string[]>([]);

  useEffect(() => {
    if (open) {
      setClassId(defaultClassId ?? classes[0]?.id ?? "");
      setNisList([]);
      setFileName("");
      setError(null);
      setIsRunning(false);
      setMissing([]);
    }
  }, [open, classes, defaultClassId]);

  const handleFile = async (file: File | null) => {
    setError(null);
    setNisList([]);
    setMissing([]);
    setFileName(file?.name ?? "");
    if (!file) return;
    if (!file.name.toLowerCase().endsWith(".xlsx")) {
      setError("Gunakan file .xlsx.");
      return;
    }

    try {
      const parsed = await readSpreadsheet(file);
      const seen = new Set<string>();
      const values: string[] = [];
      for (const [index, row] of parsed.entries()) {
        const nis = (row.nis ?? "").trim();
        if (!nis) {
          setError(`Baris ${index + 2}: NIS tidak boleh kosong.`);
          return;
        }
        const key = nis.toLowerCase();
        if (seen.has(key)) continue;
        seen.add(key);
        values.push(nis);
      }
      if (values.length === 0) {
        setError("File tidak berisi NIS.");
        return;
      }
      if (values.length > MAX_NIS) {
        setError(`Maksimal ${MAX_NIS} NIS per impor.`);
        return;
      }
      setNisList(values);
    } catch (parseError) {
      setError(parseError instanceof Error ? parseError.message : "File gagal dibaca.");
    }
  };

  const runImport = async () => {
    if (!classId) {
      setError("Pilih kelas terlebih dahulu.");
      return;
    }
    if (nisList.length === 0) return;

    setError(null);
    setIsRunning(true);
    setMissing([]);

    try {
      const { data, error: studentError } = await getSupabase()
        .from("students")
        .select("id,nis")
        .limit(5000);
      if (studentError) throw studentError;

      const byNis = new Map<string, string>();
      for (const student of (data ?? []) as StudentRef[]) {
        byNis.set(student.nis.trim().toLowerCase(), student.id);
      }

      const ids: string[] = [];
      const notFound: string[] = [];
      for (const nis of nisList) {
        const id = byNis.get(nis.toLowerCase());
        if (id) ids.push(id);
        else notFound.push(nis);
      }

      if (ids.length === 0) {
        setMissing(notFound);
        setError("Tidak ada NIS yang cocok dengan data siswa.");
        return;
      }

      const { data: response, error: rpcError } = await getSupabase().rpc("rpc_enroll_students", {
        p_student_ids: ids,
        p_class_id: classId,
        p_academic_year_id: activeYearId,
        p_idempotency_key: newUuid(),
      });
      if (rpcError) throw rpcError;

      const result = unwrapRpc<{
        enrolled_count: number;
        updated_count: number;
        skipped_count: number;
      }>(response);

      const changed = result.enrolled_count + result.updated_count;
      const className = classes.find((item) => item.id === classId)?.name ?? "kelas";
      setMissing(notFound);
      onImported(
        `${changed} siswa dimasukkan ke ${className}. ${notFound.length + result.skipped_count} baris tidak diproses.`,
        notFound,
      );
      if (notFound.length === 0 && result.skipped_count === 0) {
        onClose();
      }
    } catch (importError) {
      setError(importError instanceof Error ? importError.message : "Impor grup kelas gagal.");
    } finally {
      setIsRunning(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Impor grup kelas"
      description="Unggah file .xlsx berisi kolom nis. Siswa yang cocok akan dimasukkan ke kelas yang dipilih."
    >
      <div className="import-body">
        <div className="import-actions">
          <button type="button" className="button-quiet" onClick={() => void downloadClassGroupTemplate()}>
            <Download size={15} aria-hidden="true" /> Unduh template
          </button>
        </div>

        <div className="form-field">
          <label className="field-label" htmlFor="group-class">Kelas tujuan</label>
          <select
            id="group-class"
            value={classId}
            onChange={(event) => setClassId(event.target.value)}
            disabled={isRunning}
          >
            {classes.map((item) => (
              <option key={item.id} value={item.id}>{item.name}</option>
            ))}
          </select>
        </div>

        <div className="file-field">
          <label className="field-label" htmlFor="group-file">File .xlsx</label>
          <label className="file-input" htmlFor="group-file">
            <Upload size={18} aria-hidden="true" />
            <span>{fileName || "Pilih file daftar NIS"}</span>
          </label>
          <input
            id="group-file"
            type="file"
            accept=".xlsx"
            className="file-input-native"
            onChange={(event) => void handleFile(event.target.files?.[0] ?? null)}
            disabled={isRunning}
          />
        </div>

        {nisList.length > 0 ? (
          <div className="import-preview">
            <strong>{nisList.length} NIS siap diproses</strong>
            <ul>
              {nisList.slice(0, 6).map((nis) => (
                <li key={nis}><span>{nis}</span></li>
              ))}
            </ul>
            {nisList.length > 6 ? <p className="field-hint">Menampilkan 6 NIS pertama.</p> : null}
          </div>
        ) : null}

        {isRunning ? (
          <p className="import-progress" role="status">Memasukkan siswa ke kelas...</p>
        ) : null}

        {error ? (
          <p className="alert-error" role="alert">
            <AlertTriangle size={15} aria-hidden="true" /> {error}
          </p>
        ) : null}

        {missing.length > 0 ? (
          <div className="import-failures" role="status">
            <strong>{missing.length} NIS tidak ditemukan</strong>
            <ul>
              {missing.slice(0, 10).map((nis) => <li key={nis}><span>{nis}</span></li>)}
            </ul>
            {missing.length > 10 ? <p className="field-hint">Menampilkan 10 NIS pertama.</p> : null}
          </div>
        ) : null}

        <div className="modal-actions">
          <button type="button" className="button-quiet" onClick={onClose} disabled={isRunning}>Batal</button>
          <button
            type="button"
            className="button-primary"
            onClick={() => void runImport()}
            disabled={isRunning || nisList.length === 0 || classes.length === 0}
          >
            <FileSpreadsheet size={15} aria-hidden="true" />
            {isRunning ? "Memproses..." : "Masukkan ke kelas"}
          </button>
        </div>
      </div>
    </Modal>
  );
}
