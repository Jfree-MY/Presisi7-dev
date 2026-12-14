import { useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  DatabaseBackup,
  Download,
  FileArchive,
  LockKeyhole,
  ShieldCheck,
  Upload,
} from "lucide-react";
import { getSupabase } from "../../lib/supabase";
import {
  RESET_PHRASE,
  RESTORE_PHRASE,
  backupFileName,
  countLabel,
  createBackupZip,
  formatBackupDateTime,
  formatByteSize,
  readBackupFile,
  toFileInfo,
  type BackupFileInfo,
} from "./format";
import {
  createBackupPayload,
  resetAppData,
  restoreBackup,
  useBackupSummary,
} from "./queries";
import { DangerActionDialog } from "./danger-action-dialog";

const SUMMARY_ORDER = [
  "students",
  "classes",
  "academic_years",
  "schedules",
  "attendance",
  "attendance_requests",
  "accounts",
  "devices",
];

const numberFormatter = new Intl.NumberFormat("id-ID");

function CountGrid({ counts, order = SUMMARY_ORDER }: { counts: Record<string, number>; order?: string[] }) {
  const keys = order.filter((key) => counts[key] !== undefined);
  return (
    <dl className="backup-stats">
      {keys.map((key) => (
        <div key={key}>
          <dt>{countLabel(key)}</dt>
          <dd>{numberFormatter.format(counts[key] ?? 0)}</dd>
        </div>
      ))}
    </dl>
  );
}

export function BackupPage() {
  const queryClient = useQueryClient();
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const roleQuery = useQuery({
    queryKey: ["my-role"],
    queryFn: async () => {
      const { data, error } = await getSupabase().rpc("get_my_role");
      if (error) throw error;
      return (data ?? null) as string | null;
    },
  });
  const isAdmin = roleQuery.data === "admin";
  const summary = useBackupSummary(isAdmin);

  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isDownloading, setIsDownloading] = useState(false);
  const [fileInfo, setFileInfo] = useState<BackupFileInfo | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const [restoreOpen, setRestoreOpen] = useState(false);
  const [resetOpen, setResetOpen] = useState(false);

  const handleDownload = async () => {
    setError(null);
    setNotice(null);
    setIsDownloading(true);
    try {
      const payload = await createBackupPayload();
      const zip = createBackupZip(payload);
      const blob = new Blob([zip as unknown as BlobPart], { type: "application/zip" });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = backupFileName(payload.created_at);
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
      setNotice(
        `Backup ${formatBackupDateTime(payload.created_at)} diunduh (${formatByteSize(zip.byteLength)}).`,
      );
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Backup gagal dibuat.");
    } finally {
      setIsDownloading(false);
    }
  };

  const handleFileSelected = async (file: File | null) => {
    setFileError(null);
    setNotice(null);
    setError(null);
    if (!file) {
      setFileInfo(null);
      return;
    }
    if (!file.name.toLowerCase().endsWith(".zip")) {
      setFileInfo(null);
      setFileError("Pilih berkas backup berformat .zip.");
      return;
    }
    try {
      const buffer = new Uint8Array(await file.arrayBuffer());
      const payload = readBackupFile(buffer);
      setFileInfo(toFileInfo(file.name, file.size, payload));
    } catch (cause) {
      setFileInfo(null);
      setFileError(cause instanceof Error ? cause.message : "Berkas backup tidak dapat dibaca.");
    }
  };

  const handleRestore = async (reason: string) => {
    if (!fileInfo) throw new Error("Pilih berkas backup terlebih dahulu.");
    const result = await restoreBackup(fileInfo.payload, reason);
    await queryClient.invalidateQueries();
    const accountsRestored = (result.accounts_restored ?? 0) + (result.accounts_existing ?? 0);
    setNotice(
      `Data dipulihkan: ${numberFormatter.format(result.restored.students ?? 0)} siswa, ` +
        `${numberFormatter.format(result.restored.classes ?? 0)} kelas, ` +
        `${numberFormatter.format(result.restored.attendance ?? 0)} catatan kehadiran, ` +
        `${numberFormatter.format(accountsRestored)} akun login.` +
        (result.accounts_skipped
          ? ` ${numberFormatter.format(result.accounts_skipped)} akun dilewati karena email sudah dipakai akun lain.`
          : "") +
        (result.reopened_requests
          ? ` ${numberFormatter.format(result.reopened_requests)} pengajuan dibuka kembali karena akun peninjau tidak tersedia.`
          : ""),
    );
    setFileInfo(null);
    if (fileInputRef.current) fileInputRef.current.value = "";
  };

  const handleReset = async (reason: string) => {
    const result = await resetAppData(reason, RESET_PHRASE);
    await queryClient.invalidateQueries();
    setNotice(
      `Data aplikasi dihapus: ${numberFormatter.format(result.deleted.students ?? 0)} siswa, ` +
        `${numberFormatter.format(result.deleted.classes ?? 0)} kelas, ` +
        `${numberFormatter.format(result.deleted.accounts ?? 0)} akun non-admin. ` +
        "Akun admin dipertahankan.",
    );
  };

  if (roleQuery.isLoading) {
    return (
      <section className="page-content backup-page" aria-busy="true">
        <div className="loading-block">Memeriksa akses akun...</div>
      </section>
    );
  }

  if (roleQuery.isError) {
    return (
      <section className="page-content backup-page">
        <div className="panel error-panel" role="alert">
          <AlertTriangle size={22} aria-hidden="true" />
          <div>
            <h1>Akses gagal diperiksa</h1>
            <p>Muat ulang halaman atau hubungi administrator sistem.</p>
          </div>
        </div>
      </section>
    );
  }

  if (!isAdmin) {
    return (
      <section className="page-content backup-page">
        <header className="page-heading">
          <div>
            <p className="eyebrow">Sistem</p>
            <h1>Backup dan reset data</h1>
          </div>
        </header>
        <div className="panel empty-panel">
          <LockKeyhole size={26} aria-hidden="true" />
          <h2>Halaman ini hanya untuk Admin</h2>
          <p className="muted">
            Backup dan reset menyentuh seluruh data sekolah. Hubungi Admin bila perlu mengunduh atau memulihkan
            data.
          </p>
        </div>
      </section>
    );
  }

  const counts = summary.data?.counts ?? {};

  return (
    <section className="page-content backup-page">
      <header className="page-heading">
        <div>
          <p className="eyebrow">Sistem</p>
          <h1>Backup dan reset data</h1>
          <p className="muted">
            Unduh seluruh data sekolah sebagai satu berkas ZIP, pulihkan dari berkas backup, atau kosongkan data
            untuk memulai tahun ajaran baru.
          </p>
        </div>
      </header>

      {notice ? (
        <p className="alert-success" role="status">
          <ShieldCheck size={16} aria-hidden="true" /> {notice}
        </p>
      ) : null}
      {error ? <p className="alert-error" role="alert">{error}</p> : null}

      <div className="backup-grid">
        <section className="panel backup-panel" aria-labelledby="backup-download-title">
          <div className="panel-head">
            <div>
              <h2 id="backup-download-title">
                <Download size={17} aria-hidden="true" /> Unduh backup
              </h2>
              <p className="muted">
                Berkas ZIP berisi data siswa, kelas, jadwal, kalender, pengajuan, kehadiran, token QR, akun login
                (email, hash kata sandi, dan peran), serta identitas sekolah.
              </p>
            </div>
          </div>

          {summary.isLoading ? (
            <p className="loading-block">Menghitung data sekolah...</p>
          ) : summary.isError ? (
            <div className="alert-error" role="alert">
              <p>Ringkasan data gagal dimuat.</p>
              <button type="button" className="button-quiet button-compact" onClick={() => void summary.refetch()}>
                Coba lagi
              </button>
            </div>
          ) : (
            <>
              <CountGrid counts={counts} />
              <p className="backup-note">
                Tidak ikut dibackup: perangkat scanner, notifikasi, dan riwayat audit. Berkas memuat data pribadi dan
                hash kata sandi akun, jadi simpan di tempat aman.
              </p>
            </>
          )}

          <div className="backup-actions">
            <button
              type="button"
              className="button-primary"
              onClick={() => void handleDownload()}
              disabled={isDownloading || summary.isLoading}
            >
              <FileArchive size={16} aria-hidden="true" />
              {isDownloading ? "Menyiapkan backup..." : "Unduh backup (.zip)"}
            </button>
            <span className="backup-hint">Simpan berkas di tempat aman karena memuat data pribadi dan hash kata sandi akun.</span>
          </div>
        </section>

        <section className="panel backup-panel" aria-labelledby="backup-restore-title">
          <div className="panel-head">
            <div>
              <h2 id="backup-restore-title">
                <Upload size={17} aria-hidden="true" /> Pulihkan dari backup
              </h2>
              <p className="muted">
                Pilih berkas backup yang pernah diunduh. Seluruh data saat ini diganti dengan isi backup. Akun yang
                belum ada akan dibuat ulang dengan kata sandi lamanya, dan perangkat tetap terpasang.
              </p>
            </div>
          </div>

          <div className="backup-file-field">
            <label className="button-outline" htmlFor="backup-file">
              <Upload size={16} aria-hidden="true" /> Pilih berkas .zip
            </label>
            <input
              ref={fileInputRef}
              id="backup-file"
              className="file-input-native"
              type="file"
              accept=".zip,application/zip"
              onChange={(event) => void handleFileSelected(event.target.files?.[0] ?? null)}
            />
            <span className="backup-hint">Maksimal 30 MB.</span>
          </div>

          {fileError ? <p className="alert-error" role="alert">{fileError}</p> : null}

          {fileInfo ? (
            <div className="backup-file-summary">
              <div className="backup-file-head">
                <FileArchive size={18} aria-hidden="true" />
                <div>
                  <strong>{fileInfo.fileName}</strong>
                  <span>
                    {fileInfo.schoolName || "Sekolah tidak tercatat"} - {formatBackupDateTime(fileInfo.createdAt)} -{" "}
                    {formatByteSize(fileInfo.fileSize)}
                  </span>
                </div>
              </div>
              <CountGrid
                counts={fileInfo.counts}
                order={["students", "classes", "attendance", "accounts", "schedules", "attendance_requests", "qr_tokens"]}
              />
            </div>
          ) : (
            <p className="backup-note">Belum ada berkas dipilih. Pratinjau isi backup muncul setelah berkas dibaca.</p>
          )}

          <div className="backup-actions">
            <button
              type="button"
              className="button-outline"
              onClick={() => setRestoreOpen(true)}
              disabled={!fileInfo}
            >
              <DatabaseBackup size={16} aria-hidden="true" /> Pulihkan data
            </button>
            <span className="backup-hint">Data saat ini akan diganti seluruhnya oleh isi backup.</span>
          </div>
        </section>
      </div>

      <section className="panel backup-panel backup-danger" aria-labelledby="backup-reset-title">
        <div className="panel-head">
          <div>
            <h2 id="backup-reset-title">
              <AlertTriangle size={17} aria-hidden="true" /> Reset data aplikasi
            </h2>
            <p className="muted">
              Menghapus seluruh data operasional dan akun non-admin. Identitas sekolah, warna tema, dan akun admin
              tetap disimpan.
            </p>
          </div>
        </div>

        {summary.data ? <CountGrid counts={counts} order={["students", "classes", "attendance", "staff_accounts"]} /> : null}

        <ul className="backup-danger-list">
          <li>Terhapus: siswa, kelas, tahun ajaran, jadwal, kalender, pengajuan, kehadiran, token QR, notifikasi, perangkat, dan audit.</li>
          <li>Terhapus: akun staf, guru, dan siswa. Akun admin dipertahankan.</li>
          <li>Tetap: nama sekolah, jenjang, alamat, logo, warna tema, dan kebijakan kehadiran.</li>
        </ul>

        <div className="backup-actions">
          <button type="button" className="button-danger" onClick={() => setResetOpen(true)}>
            <AlertTriangle size={16} aria-hidden="true" /> Reset data aplikasi
          </button>
          <span className="backup-hint">Tindakan ini tidak dapat dibatalkan. Unduh backup terlebih dahulu.</span>
        </div>
      </section>

      <DangerActionDialog
        open={restoreOpen}
        onClose={() => setRestoreOpen(false)}
        title="Pulihkan data dari backup"
        description="Data saat ini diganti seluruhnya dengan isi berkas backup."
        phrase={RESTORE_PHRASE}
        confirmLabel="Pulihkan data"
        warning={
          fileInfo ? (
            <>
              <p>
                Backup <strong>{fileInfo.fileName}</strong> dari {formatBackupDateTime(fileInfo.createdAt)} akan
                dipulihkan.
              </p>
              <p>
                Data saat ini: {numberFormatter.format(counts.students ?? 0)} siswa dan{" "}
                {numberFormatter.format(counts.attendance ?? 0)} catatan kehadiran akan diganti. Unduh backup terkini
                lebih dulu bila ragu.
              </p>
              <p>
                {numberFormatter.format(fileInfo.counts.accounts ?? 0)} akun login pada backup dipulihkan dengan
                kata sandi lamanya. Akun yang sudah ada tidak diubah kata sandinya.
              </p>
            </>
          ) : null
        }
        onConfirm={handleRestore}
      />

      <DangerActionDialog
        open={resetOpen}
        onClose={() => setResetOpen(false)}
        title="Reset data aplikasi"
        description="Semua data operasional dan akun non-admin dihapus permanen."
        phrase={RESET_PHRASE}
        confirmLabel="Reset data"
        warning={
          <>
            <p>
              {numberFormatter.format(counts.students ?? 0)} siswa, {numberFormatter.format(counts.classes ?? 0)}{" "}
              kelas, dan {numberFormatter.format(counts.attendance ?? 0)} catatan kehadiran akan dihapus.
            </p>
            <p>
              {numberFormatter.format(counts.staff_accounts ?? 0)} akun non-admin ikut dihapus. Hanya akun admin yang
              tersisa.
            </p>
          </>
        }
        onConfirm={handleReset}
      />
    </section>
  );
}
