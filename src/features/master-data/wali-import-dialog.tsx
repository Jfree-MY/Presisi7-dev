import { useEffect, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Download, FileSpreadsheet, Upload } from "lucide-react";
import { Modal } from "../../components/ui/modal";
import { invokeEdgeFunction } from "../../lib/functions";
import { downloadWaliTemplate, readSpreadsheet, type SheetRow } from "../../lib/xlsx";
import type { CredentialRow } from "./credentials-dialog";

type Props = {
  open: boolean;
  onClose: () => void;
  onImported: (credentials: CredentialRow[], failures: Array<{ label: string; reason: string }>) => void;
};

type CreateUserData = {
  email: string;
  temporary_password: string;
};

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function WaliImportDialog({ open, onClose, onImported }: Props) {
  const queryClient = useQueryClient();
  const [rows, setRows] = useState<SheetRow[]>([]);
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
      if (parsed.length > 100) {
        setError("Maksimal 100 wali kelas per impor.");
        return;
      }

      const seen = new Set<string>();
      for (const [index, row] of parsed.entries()) {
        const name = row.full_name?.trim() ?? "";
        const email = row.email?.trim().toLowerCase() ?? "";
        if (name.length < 2) {
          setError(`Baris ${index + 2}: nama minimal 2 karakter.`);
          return;
        }
        if (!EMAIL_PATTERN.test(email)) {
          setError(`Baris ${index + 2}: email tidak valid.`);
          return;
        }
        if (seen.has(email)) {
          setError(`Baris ${index + 2}: email duplikat di file.`);
          return;
        }
        seen.add(email);
      }

      setRows(parsed);
    } catch (parseError) {
      setError(parseError instanceof Error ? parseError.message : "File gagal dibaca.");
    }
  };

  const runImport = async () => {
    if (rows.length === 0) return;
    setError(null);
    setIsRunning(true);
    setProgress({ current: 0, total: rows.length });

    const credentials: CredentialRow[] = [];
    const failures: Array<{ label: string; reason: string }> = [];

    for (const [index, row] of rows.entries()) {
      const name = (row.full_name ?? "").trim();
      const email = (row.email ?? "").trim().toLowerCase();
      try {
        const result = await invokeEdgeFunction<CreateUserData>("admin-create-user", {
          full_name: name,
          email,
          role: "wali_kelas",
        });
        credentials.push({
          full_name: name,
          email: result.email,
          password: result.temporary_password,
        });
      } catch (importError) {
        failures.push({
          label: email,
          reason: importError instanceof Error ? importError.message : "Gagal membuat akun.",
        });
      }
      setProgress({ current: index + 1, total: rows.length });
    }

    await queryClient.invalidateQueries({ queryKey: ["staff", "wali_kelas"] });
    setIsRunning(false);
    setProgress(null);

    if (credentials.length === 0) {
      setError(`Tidak ada akun yang berhasil dibuat. ${failures.length} baris gagal.`);
      return;
    }

    onImported(credentials, failures);
    onClose();
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Impor wali kelas"
      description="Unggah file .xlsx dengan kolom full_name dan email. Setiap baris membuat satu akun login."
    >
      <div className="import-body">
        <div className="import-actions">
          <button type="button" className="button-quiet" onClick={() => void downloadWaliTemplate()}>
            <Download size={15} aria-hidden="true" /> Unduh template
          </button>
        </div>

        <div className="file-field">
          <label className="field-label" htmlFor="wali-file">File .xlsx</label>
          <label className="file-input" htmlFor="wali-file">
            <Upload size={18} aria-hidden="true" />
            <span>{fileName || "Pilih file wali kelas"}</span>
          </label>
          <input
            id="wali-file"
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
              {rows.slice(0, 5).map((row) => (
                <li key={row.email}>
                  <span>{row.full_name}</span>
                  <span>{row.email}</span>
                </li>
              ))}
            </ul>
            {rows.length > 5 ? <p className="field-hint">Menampilkan 5 baris pertama.</p> : null}
          </div>
        ) : null}

        {progress ? (
          <p className="import-progress" role="status">
            Memproses {progress.current} dari {progress.total} akun...
          </p>
        ) : null}

        {error ? <p className="alert-error" role="alert">{error}</p> : null}

        <div className="modal-actions">
          <button type="button" className="button-quiet" onClick={onClose} disabled={isRunning}>Batal</button>
          <button
            type="button"
            className="button-primary"
            onClick={() => void runImport()}
            disabled={isRunning || rows.length === 0}
          >
            <FileSpreadsheet size={15} aria-hidden="true" />
            {isRunning ? "Mengimpor..." : `Impor ${rows.length || ""} wali kelas`}
          </button>
        </div>
      </div>
    </Modal>
  );
}

