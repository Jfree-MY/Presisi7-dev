import { newUuid } from "../../lib/uuid";
import { useEffect, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Download, FileSpreadsheet, Upload } from "lucide-react";
import { Modal } from "../../components/ui/modal";
import { getSupabase } from "../../lib/supabase";
import { downloadStudentTemplate, readSpreadsheet, type SheetRow } from "../../lib/xlsx";
import type { ClassRow } from "./queries";

type ImportResult = {
  created_count: number;
  failed_count: number;
  failed: Array<{ row: number; nis: string; reason: string }>;
};

type Props = {
  open: boolean;
  onClose: () => void;
  activeYearId: string;
  classes: ClassRow[];
  defaultClassId: string | null;
  onImported: (message: string) => void;
};

export function StudentImportDialog({
  open,
  onClose,
  activeYearId,
  classes,
  defaultClassId,
  onImported,
}: Props) {
  const queryClient = useQueryClient();
  const [rows, setRows] = useState<SheetRow[]>([]);
  const [fileName, setFileName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [isRunning, setIsRunning] = useState(false);
  const [result, setResult] = useState<ImportResult | null>(null);

  useEffect(() => {
    if (open) {
      setRows([]);
      setFileName("");
      setError(null);
      setIsRunning(false);
      setResult(null);
    }
  }, [open]);

  const classNames = new Set(classes.map((item) => item.name.trim().toLowerCase()));

  const handleFile = async (file: File | null) => {
    setError(null);
    setResult(null);
    setRows([]);
    setFileName(file?.name ?? "");
    if (!file) return;
    if (!file.name.toLowerCase().endsWith(".xlsx")) {
      setError("Gunakan file .xlsx.");
      return;
    }

    try {
      const parsed = await readSpreadsheet(file);
      if (parsed.length === 0) {
        setError("File tidak berisi baris data.");
        return;
      }
      if (parsed.length > 500) {
        setError("Maksimal 500 siswa per impor.");
        return;
      }

      for (const [index, row] of parsed.entries()) {
        const nis = row.nis?.trim() ?? "";
        const name = row.full_name?.trim() ?? "";
        const gender = (row.gender ?? "").trim().toUpperCase();
        const className = (row.class_name ?? "").trim();
        if (nis.length < 1) {
          setError(`Baris ${index + 2}: NIS wajib diisi.`);
          return;
        }
        if (name.length < 2) {
          setError(`Baris ${index + 2}: nama minimal 2 karakter.`);
          return;
        }
        if (gender && gender !== "L" && gender !== "P") {
          setError(`Baris ${index + 2}: gender harus L atau P.`);
          return;
        }
        if (className && !classNames.has(className.toLowerCase())) {
          setError(`Baris ${index + 2}: kelas ${className} tidak ada di tahun ajaran aktif.`);
          return;
        }
      }

      setRows(parsed);
    } catch (parseError) {
      setError(parseError instanceof Error ? parseError.message : "File gagal dibaca.");
    }
  };

  const runImport = async () => {
    if (rows.length === 0 || !activeYearId) return;
    setError(null);
    setIsRunning(true);
    setResult(null);

    try {
      const { data, error: rpcError } = await getSupabase().rpc("rpc_import_students", {
        p_rows: rows,
        p_academic_year_id: activeYearId,
        p_idempotency_key: newUuid(),
        ...(defaultClassId ? { p_class_id: defaultClassId } : {}),
      });
      if (rpcError) throw rpcError;

      const payload = data as {
        success?: boolean;
        message?: string;
        data?: ImportResult;
      } | null;

      if (!payload?.data) {
        throw new Error(payload?.message ?? "Impor siswa gagal.");
      }

      setResult(payload.data);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["students"] }),
        queryClient.invalidateQueries({ queryKey: ["enrollments"] }),
        queryClient.invalidateQueries({ queryKey: ["classes"] }),
      ]);

      if (payload.data.created_count > 0) {
        onImported(
          `${payload.data.created_count} siswa diimpor, ${payload.data.failed_count} baris gagal.`,
        );
      } else {
        setError("Tidak ada siswa yang berhasil diimpor.");
      }
    } catch (importError) {
      setError(importError instanceof Error ? importError.message : "Impor siswa gagal.");
    } finally {
      setIsRunning(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Impor siswa"
      description="Unggah file .xlsx dengan kolom nis, full_name, nisn, gender, dan class_name. Kolom class_name opsional bila filter kelas sudah dipilih."
    >
      <div className="import-body">
        <div className="import-actions">
          <button type="button" className="button-quiet" onClick={() => void downloadStudentTemplate()}>
            <Download size={15} aria-hidden="true" /> Unduh template
          </button>
        </div>

        {!activeYearId ? (
          <p className="alert-warning" role="alert">Aktifkan tahun ajaran sebelum mengimpor siswa.</p>
        ) : null}

        <div className="file-field">
          <label className="field-label" htmlFor="student-file">File .xlsx</label>
          <label className="file-input" htmlFor="student-file">
            <Upload size={18} aria-hidden="true" />
            <span>{fileName || "Pilih file siswa"}</span>
          </label>
          <input
            id="student-file"
            type="file"
            accept=".xlsx"
            className="file-input-native"
            onChange={(event) => void handleFile(event.target.files?.[0] ?? null)}
            disabled={isRunning}
          />
        </div>

        {rows.length > 0 ? (
          <div className="import-preview">
            <strong>{rows.length} baris siap diimpor</strong>
            <ul>
              {rows.slice(0, 5).map((row, index) => (
                <li key={`${row.nis}-${index}`}>
                  <span>{row.nis}</span>
                  <span>{row.full_name}</span>
                  <span>{row.class_name || "Tanpa kelas"}</span>
                </li>
              ))}
            </ul>
          </div>
        ) : null}

        {result ? (
          <div className="import-preview" role="status">
            <strong>{result.created_count} siswa dibuat, {result.failed_count} gagal</strong>
            {result.failed.length > 0 ? (
              <ul>
                {result.failed.slice(0, 10).map((failure) => (
                  <li key={`${failure.row}-${failure.nis}`}>
                    <span>Baris {failure.row}</span>
                    <span>{failure.nis}</span>
                    <span>{failure.reason}</span>
                  </li>
                ))}
              </ul>
            ) : null}
            {result.failed.length > 10 ? (
              <p className="field-hint">Menampilkan 10 kegagalan pertama.</p>
            ) : null}
          </div>
        ) : null}

        {error ? <p className="alert-error" role="alert">{error}</p> : null}

        <div className="modal-actions">
          <button type="button" className="button-quiet" onClick={onClose} disabled={isRunning}>Tutup</button>
          <button
            type="button"
            className="button-primary"
            onClick={() => void runImport()}
            disabled={isRunning || rows.length === 0 || !activeYearId || result !== null}
          >
            <FileSpreadsheet size={15} aria-hidden="true" />
            {isRunning ? "Mengimpor..." : `Impor ${rows.length || ""} siswa`}
          </button>
        </div>
      </div>
    </Modal>
  );
}


