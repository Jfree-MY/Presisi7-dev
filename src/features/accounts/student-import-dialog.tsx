import { useEffect, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, Download, FileSpreadsheet, Upload } from "lucide-react";
import { Modal } from "../../components/ui/modal";
import { invokeEdgeFunction } from "../../lib/functions";
import { mapWithConcurrency } from "../../lib/concurrency";
import {
  MIN_PASSWORD_LENGTH,
  passwordPolicyError,
} from "../../lib/password-policy";
import { downloadStudentAccountTemplate, readSpreadsheet } from "../../lib/xlsx";

type Props = {
  open: boolean;
  onClose: () => void;
  onImported: (message: string, failures: Array<{ nis: string; reason: string }>) => void;
};

type CreateAccountsData = {
  created_count: number;
  failed_count: number;
  failed: Array<{ row: number; nis: string; reason: string }>;
};

type InputRow = {
  nis: string;
  full_name: string;
  gender: string;
  password: string;
};

const MAX_ROWS = 100;
const CHUNK_SIZE = 20;
const CHUNK_CONCURRENCY = 3;

export function StudentImportDialog({ open, onClose, onImported }: Props) {
  const queryClient = useQueryClient();
  const [rows, setRows] = useState<InputRow[]>([]);
  const [fileName, setFileName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [progress, setProgress] = useState<{ current: number; total: number } | null>(null);
  const [isRunning, setIsRunning] = useState(false);

  useEffect(() => {
    if (open) {
      setRows([]);
      setFileName("");
      setError(null);
      setProgress(null);
      setIsRunning(false);
    }
  }, [open]);

  const handleFile = async (file: File | null) => {
    setError(null);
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
      if (parsed.length > MAX_ROWS) {
        setError(`Maksimal ${MAX_ROWS} akun siswa per impor.`);
        return;
      }

      const seen = new Set<string>();
      const prepared: InputRow[] = [];
      for (const [index, row] of parsed.entries()) {
        const nis = (row.nis ?? "").trim();
        const password = row.password ?? "";
        const gender = (row.gender ?? "").trim().toUpperCase();
        if (nis.length < 1 || nis.length > 40) {
          setError(`Baris ${index + 2}: NIS harus 1-40 karakter.`);
          return;
        }
        if (seen.has(nis.toLowerCase())) {
          setError(`Baris ${index + 2}: NIS duplikat di file.`);
          return;
        }
        seen.add(nis.toLowerCase());
        if (password.length < MIN_PASSWORD_LENGTH || password.length > 72) {
          setError(`Baris ${index + 2}: password harus ${MIN_PASSWORD_LENGTH}-72 karakter.`);
          return;
        }
        const policyMessage = passwordPolicyError(password, {
          nis,
          fullName: (row.full_name ?? "").trim(),
        });
        if (policyMessage) {
          setError(`Baris ${index + 2}: ${policyMessage}`);
          return;
        }
        if (gender && gender !== "L" && gender !== "P") {
          setError(`Baris ${index + 2}: jenis kelamin harus L atau P.`);
          return;
        }
        prepared.push({
          nis,
          full_name: (row.full_name ?? "").trim(),
          gender,
          password,
        });
      }

      setRows(prepared);
    } catch (parseError) {
      setError(parseError instanceof Error ? parseError.message : "File gagal dibaca.");
    }
  };

  const runImport = async () => {
    if (rows.length === 0) return;
    setError(null);
    setIsRunning(true);
    setProgress({ current: 0, total: rows.length });

    try {
      const chunks: InputRow[][] = [];
      for (let index = 0; index < rows.length; index += CHUNK_SIZE) {
        chunks.push(rows.slice(index, index + CHUNK_SIZE));
      }

      let finished = 0;
      const results = await mapWithConcurrency(chunks, CHUNK_CONCURRENCY, async (chunk) => {
        try {
          const response = await invokeEdgeFunction<CreateAccountsData>(
            "admin-create-student-accounts",
            { rows: chunk },
          );
          return {
            createdCount: response.created_count,
            failedCount: response.failed_count,
            failures: response.failed.map((row) => ({ nis: row.nis, reason: row.reason })),
          };
        } catch (importError) {
          const message = importError instanceof Error ? importError.message : "Impor akun siswa gagal.";
          return {
            createdCount: 0,
            failedCount: chunk.length,
            failures: chunk.map((row) => ({ nis: row.nis, reason: message })),
          };
        } finally {
          finished += chunk.length;
          setProgress({ current: finished, total: rows.length });
        }
      });

      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["student-accounts"] }),
        queryClient.invalidateQueries({ queryKey: ["students"] }),
      ]);

      const createdCount = results.reduce((total, item) => total + item.createdCount, 0);
      const failedCount = results.reduce((total, item) => total + item.failedCount, 0);
      const failures = results.flatMap((item) => item.failures);

      if (createdCount === 0) {
        setError(
          failures.length > 0
            ? `Tidak ada akun yang berhasil dibuat. ${failures[0]?.reason ?? ""}`
            : "Tidak ada akun yang berhasil dibuat.",
        );
        return;
      }

      onImported(`${createdCount} akun siswa dibuat. ${failedCount} baris gagal.`, failures);
      onClose();
    } catch (importError) {
      setError(importError instanceof Error ? importError.message : "Impor akun siswa gagal.");
    } finally {
      setIsRunning(false);
      setProgress(null);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Impor akun siswa"
      description="Unggah file .xlsx dengan kolom nis, full_name, gender, dan password. Data siswa baru otomatis dibuat bila NIS belum terdaftar."
    >
      <div className="import-body">
        <div className="import-actions">
          <button type="button" className="button-quiet" onClick={() => void downloadStudentAccountTemplate()}>
            <Download size={15} aria-hidden="true" /> Unduh template
          </button>
        </div>

        <div className="file-field">
          <label className="field-label" htmlFor="student-account-file">File .xlsx</label>
          <label className="file-input" htmlFor="student-account-file">
            <Upload size={18} aria-hidden="true" />
            <span>{fileName || "Pilih file akun siswa"}</span>
          </label>
          <input
            id="student-account-file"
            type="file"
            accept=".xlsx"
            className="file-input-native"
            onChange={(event) => void handleFile(event.target.files?.[0] ?? null)}
            disabled={isRunning}
          />
        </div>

        {rows.length > 0 ? (
          <div className="import-preview">
            <strong>{rows.length} akun siap dibuat</strong>
            <ul>
              {rows.slice(0, 5).map((row) => (
                <li key={row.nis}>
                  <span>{row.nis}</span>
                  <span>{row.full_name || "Nama dari data siswa"}</span>
                  <span>{row.gender || "-"}</span>
                </li>
              ))}
            </ul>
            {rows.length > 5 ? <p className="field-hint">Menampilkan 5 baris pertama.</p> : null}
          </div>
        ) : null}

        {progress ? (
          <p className="import-progress" role="status">
            Memproses {progress.current} dari {progress.total} akun siswa...
          </p>
        ) : null}

        {error ? <p className="alert-error" role="alert"><AlertTriangle size={15} aria-hidden="true" /> {error}</p> : null}

        <div className="modal-actions">
          <button type="button" className="button-quiet" onClick={onClose} disabled={isRunning}>Batal</button>
          <button
            type="button"
            className="button-primary"
            onClick={() => void runImport()}
            disabled={isRunning || rows.length === 0}
          >
            <FileSpreadsheet size={15} aria-hidden="true" />
            {isRunning ? "Mengimpor..." : `Impor ${rows.length || ""} akun siswa`}
          </button>
        </div>
      </div>
    </Modal>
  );
}
