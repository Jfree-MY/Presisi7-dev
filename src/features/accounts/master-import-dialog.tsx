import { useEffect, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Download, FileSpreadsheet, Upload } from "lucide-react";
import { Modal } from "../../components/ui/modal";
import { invokeEdgeFunction } from "../../lib/functions";
import { mapWithConcurrency } from "../../lib/concurrency";
import { downloadMasterAccountTemplate, readSpreadsheet, type SheetRow } from "../../lib/xlsx";
import type { CredentialRow } from "../master-data/credentials-dialog";
import { masterRoleLabels, type MasterRole } from "./queries";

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

const roleAliases: Record<string, MasterRole> = {
  admin: "admin",
  administrator: "admin",
  "staff tu": "petugas_tu",
  staff_tu: "petugas_tu",
  petugas_tu: "petugas_tu",
  "petugas piket": "petugas_tu",
  petugas_piket: "petugas_tu",
  guru: "wali_kelas",
  "wali kelas": "wali_kelas",
  wali_kelas: "wali_kelas",
};

function parseRole(value: string): MasterRole | null {
  return roleAliases[value.trim().toLowerCase()] ?? null;
}

export function MasterImportDialog({ open, onClose, onImported }: Props) {
  const queryClient = useQueryClient();
  const [rows, setRows] = useState<Array<SheetRow & { role_value: MasterRole }>>([]);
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
        setError("Maksimal 100 akun master per impor.");
        return;
      }

      const seen = new Set<string>();
      const prepared: Array<SheetRow & { role_value: MasterRole }> = [];
      for (const [index, row] of parsed.entries()) {
        const name = row.full_name?.trim() ?? "";
        const email = row.email?.trim().toLowerCase() ?? "";
        const role = parseRole(row.role ?? "");
        if (name.length < 2) {
          setError(`Baris ${index + 2}: nama minimal 2 karakter.`);
          return;
        }
        if (!EMAIL_PATTERN.test(email)) {
          setError(`Baris ${index + 2}: email tidak valid.`);
          return;
        }
        if (!role) {
          setError(`Baris ${index + 2}: role harus admin, petugas_tu, atau wali_kelas.`);
          return;
        }
        if (seen.has(email)) {
          setError(`Baris ${index + 2}: email duplikat di file.`);
          return;
        }
        seen.add(email);
        prepared.push({ ...row, role_value: role });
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

    const credentials: CredentialRow[] = [];
    const failures: Array<{ label: string; reason: string }> = [];
    let finished = 0;

    const results = await mapWithConcurrency(rows, 5, async (row) => {
      const name = (row.full_name ?? "").trim();
      const email = (row.email ?? "").trim().toLowerCase();
      let outcome: { credential?: CredentialRow; failure?: { label: string; reason: string } };
      try {
        const result = await invokeEdgeFunction<CreateUserData>("admin-create-user", {
          full_name: name,
          email,
          role: row.role_value,
        });
        outcome = {
          credential: {
            full_name: name,
            email: result.email,
            password: result.temporary_password,
          },
        };
      } catch (importError) {
        outcome = {
          failure: {
            label: email,
            reason: importError instanceof Error ? importError.message : "Gagal membuat akun.",
          },
        };
      }
      finished += 1;
      setProgress({ current: finished, total: rows.length });
      return outcome;
    });

    for (const result of results) {
      if (result.credential) credentials.push(result.credential);
      if (result.failure) failures.push(result.failure);
    }

    await queryClient.invalidateQueries({ queryKey: ["staff", "master-accounts"] });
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
      title="Impor akun master"
      description="Unggah file .xlsx dengan kolom full_name, email, dan role. Setiap baris membuat satu akun login."
    >
      <div className="import-body">
        <div className="import-actions">
          <button type="button" className="button-quiet" onClick={() => void downloadMasterAccountTemplate()}>
            <Download size={15} aria-hidden="true" /> Unduh template
          </button>
        </div>

        <div className="file-field">
          <label className="field-label" htmlFor="master-file">File .xlsx</label>
          <label className="file-input" htmlFor="master-file">
            <Upload size={18} aria-hidden="true" />
            <span>{fileName || "Pilih file akun master"}</span>
          </label>
          <input
            id="master-file"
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
                <li key={row.email}>
                  <span>{row.full_name}</span>
                  <span>{row.email}</span>
                  <span>{masterRoleLabels[row.role_value]}</span>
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
            {isRunning ? "Mengimpor..." : `Impor ${rows.length || ""} akun`}
          </button>
        </div>
      </div>
    </Modal>
  );
}
