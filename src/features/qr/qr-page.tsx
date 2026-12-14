import { newUuid } from "../../lib/uuid";
import { useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  ChevronLeft,
  ChevronRight,
  Download,
  FileDown,
  LockKeyhole,
  Plus,
  Printer,
  QrCode,
  RefreshCw,
  RotateCcw,
  Search,
  Stamp,
} from "lucide-react";
import { getSupabase } from "../../lib/supabase";
import { unwrapRpc } from "../../lib/rpc";
import { useDebouncedValue } from "../../lib/use-debounced-value";
import type { Database } from "../../lib/database.types";
import { QrPrintDialog, type QrCard } from "./qr-print-dialog";
import { ClassPrintDialog } from "./class-print-dialog";
import { DeleteDialog } from "../master-data/delete-dialog";
import { ConfirmDialog } from "../../components/ui/confirm-dialog";

type AppRole = Database["public"]["Enums"]["app_role"];

type QrStudent = {
  student_id: string;
  nis: string;
  full_name: string;
  class_id: string | null;
  class_name: string | null;
  token_id: string | null;
  issued_at: string | null;
  has_active_token: boolean;
};

type QrPayload = {
  success: boolean;
  message: string;
  data: {
    students: QrStudent[];
    total: number;
  };
};

type QrSummary = {
  total: number;
  active: number;
  missing: number;
};

type IssuedRow = {
  student_id: string;
  token_id: string;
  student_name: string;
  nis: string;
  issued_at: string;
  raw_token?: string;
  class_id?: string | null | undefined;
  class_name?: string | null | undefined;
};

type BulkIssueResult = {
  issued: IssuedRow[];
  failed: Array<{ student_id: string; reason: string }>;
  issued_count: number;
  failed_count: number;
};

type PrintableRow = {
  student_id: string;
  token_id: string;
  student_name: string;
  nis: string;
  class_id?: string | null | undefined;
  class_name?: string | null | undefined;
};

const dateFormatter = new Intl.DateTimeFormat("id-ID", {
  day: "numeric",
  month: "short",
  year: "numeric",
  timeZone: "UTC",
});

const MAX_SELECTION = 1000;

function csvCell(value: string): string {
  return `"${value.replace(/"/g, '""')}"`;
}

export function QrPage() {
  const queryClient = useQueryClient();
  const pageCheckboxRef = useRef<HTMLInputElement | null>(null);
  const [search, setSearch] = useState("");
  const [classFilter, setClassFilter] = useState("");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(50);
  const [cards, setCards] = useState<QrCard[]>([]);
  const [printOpen, setPrintOpen] = useState(false);
  const [classPrintOpen, setClassPrintOpen] = useState(false);
  const [revokeTargets, setRevokeTargets] = useState<QrStudent[] | null>(null);
  const [reissueTarget, setReissueTarget] = useState<QrStudent | null>(null);
  const [selected, setSelected] = useState<Map<string, QrStudent>>(new Map());
  const [isSelectingAll, setIsSelectingAll] = useState(false);
  const [isPrintingClass, setIsPrintingClass] = useState(false);
  const [isExporting, setIsExporting] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const debouncedSearch = useDebouncedValue(search);

  const roleQuery = useQuery({
    queryKey: ["my-role"],
    queryFn: async () => {
      const { data, error } = await getSupabase().rpc("get_my_role");
      if (error) throw error;
      return (data ?? null) as AppRole | null;
    },
  });

  const isAllowed = roleQuery.data === "admin" || roleQuery.data === "petugas_tu";

  const yearQuery = useQuery({
    queryKey: ["academic-years", "active"],
    enabled: isAllowed,
    queryFn: async () => {
      const { data, error } = await getSupabase()
        .from("academic_years")
        .select("id,name")
        .eq("is_active", true)
        .maybeSingle();
      if (error) throw error;
      return data;
    },
  });

  const activeYear = yearQuery.data;

  const classesQuery = useQuery({
    queryKey: ["classes", activeYear?.id ?? "none"],
    enabled: isAllowed && Boolean(activeYear),
    queryFn: async () => {
      if (!activeYear) return [];
      const { data, error } = await getSupabase()
        .from("classes")
        .select("id,name")
        .eq("academic_year_id", activeYear.id)
        .order("name");
      if (error) throw error;
      return data ?? [];
    },
  });

  const qrQuery = useQuery({
    queryKey: ["qr-status", debouncedSearch, classFilter, page, pageSize],
    enabled: isAllowed,
    queryFn: async () => {
      const { data, error } = await getSupabase().rpc("rpc_list_student_qr_status", {
        p_limit: pageSize,
        p_offset: (page - 1) * pageSize,
        ...(classFilter ? { p_class_id: classFilter } : {}),
        ...(debouncedSearch ? { p_search: debouncedSearch } : {}),
      });
      if (error) throw error;
      const payload = data as QrPayload | null;
      if (!payload?.success) throw new Error(payload?.message ?? "Status QR gagal dimuat.");
      return payload.data;
    },
  });

  const summaryQuery = useQuery({
    queryKey: ["qr-summary", debouncedSearch, classFilter],
    enabled: isAllowed,
    queryFn: async (): Promise<QrSummary> => {
      const { data, error } = await getSupabase().rpc("rpc_qr_summary", {
        ...(classFilter ? { p_class_id: classFilter } : {}),
        ...(debouncedSearch ? { p_search: debouncedSearch } : {}),
      });
      if (error) throw error;
      return unwrapRpc<QrSummary>(data);
    },
  });

  const rows = qrQuery.data?.students ?? [];
  const total = qrQuery.data?.total ?? 0;
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const rangeStart = total === 0 ? 0 : (page - 1) * pageSize + 1;
  const rangeEnd = Math.min(page * pageSize, total);

  const selectedRows = useMemo(() => Array.from(selected.values()), [selected]);
  const selectedActive = selectedRows.filter((row) => row.token_id);
  const selectedMissing = selectedRows.filter((row) => !row.token_id);
  const pageSelectedCount = rows.filter((row) => selected.has(row.student_id)).length;
  const allPageSelected = rows.length > 0 && pageSelectedCount === rows.length;

  useEffect(() => {
    setPage(1);
  }, [debouncedSearch, classFilter, pageSize]);

  useEffect(() => {
    setSelected(new Map());
  }, [debouncedSearch, classFilter]);

  useEffect(() => {
    if (page > totalPages) setPage(totalPages);
  }, [page, totalPages]);

  useEffect(() => {
    if (pageCheckboxRef.current) {
      pageCheckboxRef.current.indeterminate = pageSelectedCount > 0 && pageSelectedCount < rows.length;
    }
  }, [pageSelectedCount, rows.length]);

  const classById = new Map((classesQuery.data ?? []).map((item) => [item.id, item.name]));

  const refreshQr = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["qr-status"] }),
      queryClient.invalidateQueries({ queryKey: ["qr-summary"] }),
    ]);
  };

  const fetchAllStatus = async (options: { classId?: string; search?: string } = {}) => {
    const collected: QrStudent[] = [];
    let offset = 0;
    while (true) {
      const { data, error } = await getSupabase().rpc("rpc_list_student_qr_status", {
        p_limit: 500,
        p_offset: offset,
        ...(options.classId ? { p_class_id: options.classId } : {}),
        ...(options.search ? { p_search: options.search } : {}),
      });
      if (error) throw error;
      const payload = data as QrPayload | null;
      if (!payload?.success) throw new Error(payload?.message ?? "Daftar siswa gagal dimuat.");
      collected.push(...payload.data.students);
      if (collected.length > MAX_SELECTION) {
        throw new Error(`Maksimal ${MAX_SELECTION} siswa sekali proses. Persempit filter terlebih dahulu.`);
      }
      if (collected.length >= payload.data.total || payload.data.students.length === 0) break;
      offset += 500;
    }
    return collected;
  };

  const openCards = (printable: PrintableRow[], fallbackClassId?: string | null) => {
    if (printable.length === 0) {
      setCards([]);
      setPrintOpen(false);
      return;
    }
    setCards(
      printable.map((row) => ({
        student_name: row.student_name,
        nis: row.nis,
        class_name: classById.get(row.class_id ?? fallbackClassId ?? "") ?? row.class_name ?? "",
        qr_value: row.token_id,
      })),
    );
    setPrintOpen(true);
  };

  const printStudents = (students: QrStudent[]) => {
    openCards(
      students
        .filter((student): student is QrStudent & { token_id: string } => Boolean(student.token_id))
        .map((student) => ({
          student_id: student.student_id,
          token_id: student.token_id,
          student_name: student.full_name,
          nis: student.nis,
          class_id: student.class_id,
        })),
    );
  };

  const toggleStudent = (student: QrStudent) => {
    setSelected((current) => {
      const next = new Map(current);
      if (next.has(student.student_id)) next.delete(student.student_id);
      else next.set(student.student_id, student);
      return next;
    });
  };

  const togglePage = () => {
    setSelected((current) => {
      const next = new Map(current);
      if (allPageSelected) {
        rows.forEach((row) => next.delete(row.student_id));
      } else {
        rows.forEach((row) => next.set(row.student_id, row));
      }
      return next;
    });
  };

  const selectAllFiltered = async () => {
    setActionError(null);
    setIsSelectingAll(true);
    try {
      const all = await fetchAllStatus({ classId: classFilter, search: debouncedSearch });
      setSelected(new Map(all.map((student) => [student.student_id, student])));
      setNotice(`${all.length} siswa dipilih.`);
    } catch (error) {
      setActionError(error instanceof Error ? error.message : "Siswa gagal dipilih.");
    } finally {
      setIsSelectingAll(false);
    }
  };

  const issueMutation = useMutation({
    mutationFn: async (student: QrStudent) => {
      const { data, error } = await getSupabase().rpc("rpc_issue_qr_token", {
        p_student_id: student.student_id,
        p_idempotency_key: newUuid(),
      });
      if (error) throw error;
      const result = unwrapRpc<IssuedRow>(data);
      return { ...result, class_id: student.class_id ?? undefined };
    },
    onSuccess: async (result) => {
      await refreshQr();
      setNotice(`Kartu QR ${result.student_name} diterbitkan.`);
      setActionError(null);
      setReissueTarget(null);
      openCards([result]);
    },
    onError: (error) => {
      setActionError(error instanceof Error ? error.message : "Token QR gagal diterbitkan.");
    },
  });

  const bulkMutation = useMutation({
    mutationFn: async () => {
      const { data, error } = await getSupabase().rpc("rpc_bulk_issue_qr_tokens", {
        p_mode: "missing_only",
        p_idempotency_key: newUuid(),
      });
      if (error) throw error;
      const result = unwrapRpc<BulkIssueResult>(data);
      const status = await fetchAllStatus();
      const classByStudent = new Map(status.map((row) => [row.student_id, row.class_id]));
      return result.issued.map((row) => ({
        ...row,
        class_id: classByStudent.get(row.student_id) ?? null,
      }));
    },
    onSuccess: async (issued) => {
      await refreshQr();
      setSelected(new Map());
      if (issued.length === 0) {
        setNotice("Semua siswa aktif sudah memiliki kartu QR.");
        setActionError(null);
        return;
      }
      setNotice(`${issued.length} kartu QR diterbitkan.`);
      setActionError(null);
      openCards(issued);
    },
    onError: (error) => {
      setActionError(error instanceof Error ? error.message : "Token QR massal gagal diterbitkan.");
    },
  });

  const bulkIssueSelectedMutation = useMutation({
    mutationFn: async (students: QrStudent[]) => {
      const { data, error } = await getSupabase().rpc("rpc_bulk_issue_qr_tokens", {
        p_student_ids: students.map((student) => student.student_id),
        p_mode: "missing_only",
        p_idempotency_key: newUuid(),
      });
      if (error) throw error;
      const result = unwrapQrBulk(data);
      const classByStudent = new Map(students.map((row) => [row.student_id, row.class_id]));
      return result.issued.map((row) => ({
        ...row,
        class_id: classByStudent.get(row.student_id) ?? null,
      }));
    },
    onSuccess: async (issued) => {
      await refreshQr();
      setSelected(new Map());
      setNotice(
        `${issued.length} kartu QR diterbitkan untuk siswa terpilih.` +
          (issued.length === 0 ? " Semua yang dipilih sudah punya kartu." : ""),
      );
      setActionError(null);
      if (issued.length > 0) openCards(issued);
    },
    onError: (error) => {
      setActionError(error instanceof Error ? error.message : "Kartu terpilih gagal diterbitkan.");
    },
  });

  const revokeMutation = useMutation({
    mutationFn: async ({ students, reason }: { students: QrStudent[]; reason: string }) => {
      const tokenIds = students.map((student) => student.token_id).filter((id): id is string => Boolean(id));
      if (tokenIds.length === 0) throw new Error("Tidak ada kartu aktif yang dapat dicabut.");
      const { data, error } = await getSupabase().rpc("rpc_bulk_revoke_qr_tokens", {
        p_token_ids: tokenIds,
        p_reason: reason,
        p_idempotency_key: newUuid(),
      });
      if (error) throw error;
      return unwrapRpc<{ revoked_count: number; skipped_count: number }>(data);
    },
    onSuccess: async (result, variables) => {
      await refreshQr();
      setSelected(new Map());
      setNotice(
        `${result.revoked_count} kartu QR dicabut` +
          (result.skipped_count > 0 ? `, ${result.skipped_count} dilewati` : "") +
          ".",
      );
      setActionError(null);
      setRevokeTargets(null);
      if (variables.students.length === 1) {
        setNotice(`Kartu QR ${variables.students[0]?.full_name ?? "siswa"} dicabut.`);
      }
    },
    onError: (error) => {
      setActionError(error instanceof Error ? error.message : "Kartu QR gagal dicabut.");
    },
  });

  const printClassCards = async (classId: string, className: string) => {
    setIsPrintingClass(true);
    try {
      const collected = await fetchAllStatus({ classId });
      if (collected.length === 0) throw new Error("Kelas ini belum memiliki siswa aktif.");
      if (collected.length > MAX_SELECTION) {
        throw new Error(`Maksimal ${MAX_SELECTION} siswa per cetak kelas.`);
      }
      const printable = collected.filter((student) => student.token_id);
      const skipped = collected.length - printable.length;
      if (printable.length === 0) {
        throw new Error("Belum ada kartu aktif di kelas ini. Terbitkan kartu terlebih dahulu.");
      }
      setNotice(
        `${printable.length} kartu ${className} siap dicetak` +
          (skipped > 0 ? `, ${skipped} siswa belum punya kartu dan dilewati` : "") +
          ". Tidak ada token baru yang dibuat.",
      );
      setActionError(null);
      printStudents(printable);
    } finally {
      setIsPrintingClass(false);
    }
  };

  const exportCsv = async () => {
    setActionError(null);
    setIsExporting(true);
    try {
      const all = await fetchAllStatus({ classId: classFilter, search: debouncedSearch });
      const header = ["NIS", "Nama", "Kelas", "Status kartu", "Diterbitkan"];
      const lines = all.map((row) =>
        [
          row.nis,
          row.full_name,
          row.class_name ?? "",
          row.token_id ? "Aktif" : "Belum ada",
          row.issued_at ? dateFormatter.format(new Date(row.issued_at)) : "",
        ]
          .map(csvCell)
          .join(";"),
      );
      const csv = `\uFEFF${header.map(csvCell).join(";")}\r\n${lines.join("\r\n")}`;
      const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `status-qr-${new Date().toISOString().slice(0, 10)}.csv`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
      setNotice(`Status QR ${all.length} siswa diunduh sebagai CSV.`);
    } catch (error) {
      setActionError(error instanceof Error ? error.message : "CSV gagal dibuat.");
    } finally {
      setIsExporting(false);
    }
  };

  if (roleQuery.isLoading) {
    return (
      <section className="page-content qr-page" aria-busy="true">
        <div className="loading-block">Memeriksa akses akun...</div>
      </section>
    );
  }

  if (roleQuery.isError) {
    return (
      <section className="page-content qr-page">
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

  if (!isAllowed) {
    return (
      <section className="page-content qr-page">
        <header className="page-heading">
          <div>
            <p className="eyebrow">QR SISWA</p>
            <h1>Kartu QR</h1>
          </div>
        </header>
        <div className="panel empty-panel">
          <LockKeyhole size={26} aria-hidden="true" />
          <h2>Akses QR dibatasi</h2>
          <p className="muted">Halaman ini hanya untuk admin dan petugas TU.</p>
        </div>
      </section>
    );
  }

  const summary = summaryQuery.data;
  const isBusy =
    bulkMutation.isPending ||
    bulkIssueSelectedMutation.isPending ||
    revokeMutation.isPending ||
    isPrintingClass ||
    isSelectingAll ||
    isExporting;

  return (
    <section className="page-content qr-page">
      <header className="page-heading">
        <div>
          <p className="eyebrow">QR SISWA</p>
          <h1>Kartu QR</h1>
          <p className="muted">
            Kartu yang sudah terbit dapat dicetak ulang kapan saja tanpa membuat token baru. Terbitkan ulang hanya
            bila kartu lama hilang.
          </p>
        </div>
        <div className="panel-actions">
          <button
            type="button"
            className="button-quiet"
            onClick={() => setClassPrintOpen(true)}
            disabled={isBusy || (classesQuery.data ?? []).length === 0}
          >
            <FileDown size={16} aria-hidden="true" /> Cetak per kelas
          </button>
          <button
            type="button"
            className="button-outline"
            onClick={() => {
              setNotice(null);
              setActionError(null);
              bulkMutation.mutate();
            }}
            disabled={isBusy}
          >
            <Stamp size={16} aria-hidden="true" />
            {bulkMutation.isPending ? "Menerbitkan..." : "Terbitkan yang belum punya"}
          </button>
        </div>
      </header>

      {notice ? <p className="alert-success" role="status">{notice}</p> : null}
      {actionError ? <p className="alert-error" role="alert">{actionError}</p> : null}

      <section className="panel" aria-labelledby="qr-list-title">
        <div className="panel-head">
          <div>
            <h2 id="qr-list-title">Status QR siswa</h2>
            <p className="muted">
              {summary
                ? `${summary.active} kartu aktif, ${summary.missing} belum punya, dari ${summary.total} siswa aktif.`
                : `${total} siswa aktif pada tahun ajaran ini.`}
            </p>
          </div>
          <button
            type="button"
            className="button-quiet button-compact"
            onClick={() => void exportCsv()}
            disabled={isBusy || total === 0}
          >
            <Download size={14} aria-hidden="true" />
            {isExporting ? "Menyiapkan..." : "Unduh CSV status"}
          </button>
        </div>

        <div className="student-toolbar qr-toolbar">
          <div className="form-field">
            <label className="field-label" htmlFor="qr-search">Cari siswa</label>
            <div className="search-input">
              <Search size={16} aria-hidden="true" />
              <input
                id="qr-search"
                type="search"
                placeholder="Nama atau NIS"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
              />
            </div>
          </div>
          <div className="form-field">
            <label className="field-label" htmlFor="qr-class">Kelas</label>
            <select id="qr-class" value={classFilter} onChange={(event) => setClassFilter(event.target.value)}>
              <option value="">Semua kelas</option>
              {(classesQuery.data ?? []).map((item) => (
                <option key={item.id} value={item.id}>{item.name}</option>
              ))}
            </select>
          </div>
          <div className="form-field">
            <label className="field-label" htmlFor="qr-page-size">Baris</label>
            <select id="qr-page-size" value={pageSize} onChange={(event) => setPageSize(Number(event.target.value))}>
              <option value={50}>50</option>
              <option value={100}>100</option>
              <option value={200}>200</option>
            </select>
          </div>
        </div>

        {qrQuery.isLoading ? (
          <p className="loading-block">Memuat status QR...</p>
        ) : qrQuery.isError ? (
          <div className="inline-error" role="alert">
            <p>Status QR gagal dimuat.</p>
            <button type="button" className="button-quiet" onClick={() => void qrQuery.refetch()}>
              <RefreshCw size={15} aria-hidden="true" /> Coba lagi
            </button>
          </div>
        ) : rows.length === 0 ? (
          <div className="empty-panel empty-panel-compact">
            <QrCode size={24} aria-hidden="true" />
            <h3>Tidak ada siswa</h3>
            <p className="muted">
              {debouncedSearch || classFilter
                ? "Tidak ada siswa yang cocok dengan filter ini."
                : "Tambahkan siswa terlebih dahulu di Data master."}
            </p>
          </div>
        ) : (
          <>
            <div className="qr-select-head">
              <label className="form-check">
                <input
                  ref={pageCheckboxRef}
                  type="checkbox"
                  checked={allPageSelected}
                  onChange={togglePage}
                  disabled={isBusy}
                />
                Pilih semua di halaman ini ({rows.length})
              </label>
              <button
                type="button"
                className="button-quiet button-compact"
                onClick={() => void selectAllFiltered()}
                disabled={isBusy || total === 0}
              >
                {isSelectingAll ? "Memilih..." : `Pilih semua ${total} siswa`}
              </button>
            </div>

            {selected.size > 0 ? (
              <div className="qr-bulkbar" role="region" aria-label="Aksi kartu terpilih">
                <strong>{selected.size} siswa dipilih</strong>
                <div className="qr-bulkbar-actions">
                  <button
                    type="button"
                    className="button-outline button-compact"
                    onClick={() => bulkIssueSelectedMutation.mutate(selectedMissing)}
                    disabled={selectedMissing.length === 0 || isBusy}
                  >
                    <Plus size={14} aria-hidden="true" /> Terbitkan kartu ({selectedMissing.length})
                  </button>
                  <button
                    type="button"
                    className="button-outline button-compact"
                    onClick={() => printStudents(selectedActive)}
                    disabled={selectedActive.length === 0}
                  >
                    <Printer size={14} aria-hidden="true" /> Cetak kartu ({selectedActive.length})
                  </button>
                  <button
                    type="button"
                    className="button-quiet button-compact"
                    onClick={() => setRevokeTargets(selectedActive)}
                    disabled={selectedActive.length === 0 || isBusy}
                  >
                    Cabut kartu ({selectedActive.length})
                  </button>
                  <button
                    type="button"
                    className="button-quiet button-compact"
                    onClick={() => setSelected(new Map())}
                  >
                    Bersihkan pilihan
                  </button>
                </div>
              </div>
            ) : null}

            <ul className="qr-list">
              {rows.map((student) => (
                <li key={student.student_id}>
                  <label className="qr-row-check">
                    <input
                      type="checkbox"
                      checked={selected.has(student.student_id)}
                      onChange={() => toggleStudent(student)}
                      aria-label={`Pilih ${student.full_name}`}
                    />
                  </label>
                  <div className="student-identity">
                    <strong>{student.full_name}</strong>
                    <span>NIS {student.nis}</span>
                  </div>
                  <span className="student-class">{student.class_name ?? "Belum ada kelas"}</span>
                  <span className={student.has_active_token ? "status-pill status-active" : "status-pill status-inactive"}>
                    {student.has_active_token ? "Aktif" : "Belum ada"}
                  </span>
                  <span className="qr-issued">
                    {student.issued_at
                      ? dateFormatter.format(new Date(student.issued_at))
                      : "Belum diterbitkan"}
                  </span>
                  <div className="row-actions">
                    {student.token_id ? (
                      <>
                        <button
                          type="button"
                          className="button-outline button-compact"
                          onClick={() => printStudents([student])}
                        >
                          <Printer size={14} aria-hidden="true" /> Cetak
                        </button>
                        <button
                          type="button"
                          className="button-quiet button-compact"
                          onClick={() => setReissueTarget(student)}
                          disabled={isBusy}
                          title="Cabut kartu lama lalu terbitkan kartu baru"
                        >
                          <RotateCcw size={14} aria-hidden="true" /> Terbitkan ulang
                        </button>
                        <button
                          type="button"
                          className="button-quiet button-compact"
                          onClick={() => setRevokeTargets([student])}
                          disabled={isBusy}
                        >
                          Cabut
                        </button>
                      </>
                    ) : (
                      <button
                        type="button"
                        className="button-outline button-compact"
                        onClick={() => issueMutation.mutate(student)}
                        disabled={isBusy}
                      >
                        <Plus size={14} aria-hidden="true" /> Terbitkan
                      </button>
                    )}
                  </div>
                </li>
              ))}
            </ul>
            <div className="pagination">
              <span>Menampilkan {rangeStart}-{rangeEnd} dari {total}</span>
              <div className="pagination-actions">
                <button
                  type="button"
                  className="button-quiet button-compact"
                  onClick={() => setPage((current) => Math.max(1, current - 1))}
                  disabled={page <= 1}
                >
                  <ChevronLeft size={15} aria-hidden="true" /> Sebelumnya
                </button>
                <span>Halaman {page} dari {totalPages}</span>
                <button
                  type="button"
                  className="button-quiet button-compact"
                  onClick={() => setPage((current) => Math.min(totalPages, current + 1))}
                  disabled={page >= totalPages}
                >
                  Berikutnya <ChevronRight size={15} aria-hidden="true" />
                </button>
              </div>
            </div>
          </>
        )}
      </section>

      <ClassPrintDialog
        open={classPrintOpen}
        onClose={() => setClassPrintOpen(false)}
        classes={classesQuery.data ?? []}
        initialClassId={classFilter || null}
        onConfirm={printClassCards}
      />
      <QrPrintDialog
        open={printOpen}
        onClose={() => setPrintOpen(false)}
        cards={cards}
      />
      <DeleteDialog
        open={revokeTargets !== null}
        onClose={() => setRevokeTargets(null)}
        title={revokeTargets && revokeTargets.length > 1 ? "Cabut beberapa kartu QR" : "Cabut kartu QR"}
        description={
          revokeTargets
            ? revokeTargets.length === 1
              ? `Kartu QR ${revokeTargets[0]?.full_name ?? "siswa"} akan dicabut. Kartu lama tidak dapat dipakai lagi.`
              : `${revokeTargets.length} kartu QR akan dicabut. Semua kartu lama tidak dapat dipakai lagi.`
            : ""
        }
        confirmLabel={revokeTargets && revokeTargets.length > 1 ? "Cabut semua" : "Cabut kartu"}
        onConfirm={async (reason) => {
          if (!revokeTargets || revokeTargets.length === 0) return;
          await revokeMutation.mutateAsync({ students: revokeTargets, reason });
        }}
      />
      <ConfirmDialog
        open={reissueTarget !== null}
        onClose={() => setReissueTarget(null)}
        title="Terbitkan ulang kartu QR"
        description={
          reissueTarget
            ? `Kartu lama ${reissueTarget.full_name} akan dicabut dan token baru dibuat.`
            : ""
        }
        confirmLabel="Terbitkan ulang"
        tone="danger"
        warning="Gunakan hanya bila kartu lama hilang atau rusak. Kartu lama langsung tidak berlaku setelah token baru diterbitkan."
        onConfirm={async () => {
          if (!reissueTarget) return;
          await issueMutation.mutateAsync(reissueTarget);
        }}
      />
    </section>
  );
}

function unwrapQrBulk(payload: unknown): BulkIssueResult {
  return unwrapRpc<BulkIssueResult>(payload);
}
