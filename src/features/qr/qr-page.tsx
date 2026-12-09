import { newUuid } from "../../lib/uuid";
import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  ChevronLeft,
  ChevronRight,
  FileDown,
  LockKeyhole,
  Plus,
  QrCode,
  RefreshCw,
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

type IssuedRow = {
  student_id: string;
  token_id: string;
  student_name: string;
  nis: string;
  issued_at: string;
  raw_token: string;
};

const CARD_SCHOOL_NAME = "SMK Negeri 7 Pandeglang";

const dateFormatter = new Intl.DateTimeFormat("id-ID", {
  day: "numeric",
  month: "short",
  year: "numeric",
  timeZone: "UTC",
});

export function QrPage() {
  const queryClient = useQueryClient();
  const [search, setSearch] = useState("");
  const [classFilter, setClassFilter] = useState("");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(50);
  const [cards, setCards] = useState<QrCard[]>([]);
  const [printOpen, setPrintOpen] = useState(false);
  const [classPrintOpen, setClassPrintOpen] = useState(false);
  const [revokeTarget, setRevokeTarget] = useState<QrStudent | null>(null);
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

  const rows = qrQuery.data?.students ?? [];
  const total = qrQuery.data?.total ?? 0;
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const rangeStart = total === 0 ? 0 : (page - 1) * pageSize + 1;
  const rangeEnd = Math.min(page * pageSize, total);

  useEffect(() => {
    setPage(1);
  }, [debouncedSearch, classFilter, pageSize]);

  useEffect(() => {
    if (page > totalPages) setPage(totalPages);
  }, [page, totalPages]);

  const classById = new Map((classesQuery.data ?? []).map((item) => [item.id, item.name]));

  const openCards = (issued: IssuedRow[]) => {
    setCards(
      issued.map((row) => ({
        student_name: row.student_name,
        nis: row.nis,
        class_name: classById.get((row as IssuedRow & { class_id?: string }).class_id ?? "") ?? "",
        raw_token: row.raw_token,
      })),
    );
    setPrintOpen(true);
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
      await queryClient.invalidateQueries({ queryKey: ["qr-status"] });
      setNotice(`Token QR untuk ${result.student_name} diterbitkan.`);
      setActionError(null);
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
      const result = unwrapRpc<{ issued: IssuedRow[] }>(data);

      const { data: statusData } = await getSupabase().rpc("rpc_list_student_qr_status", {
        p_limit: 500,
        p_offset: 0,
      });
      const statusPayload = statusData as QrPayload | null;
      const classByStudent = new Map(
        (statusPayload?.data?.students ?? []).map((row) => [row.student_id, row.class_id ?? undefined]),
      );

      return result.issued.map((row) => ({
        ...row,
        class_id: classByStudent.get(row.student_id),
      }));
    },
    onSuccess: async (issued) => {
      await queryClient.invalidateQueries({ queryKey: ["qr-status"] });
      if (issued.length === 0) {
        setNotice("Semua siswa aktif sudah memiliki token QR.");
        setActionError(null);
        return;
      }
      setNotice(`${issued.length} token QR diterbitkan.`);
      setActionError(null);
      openCards(issued);
    },
    onError: (error) => {
      setActionError(error instanceof Error ? error.message : "Token QR massal gagal diterbitkan.");
    },
  });

  const printClassCards = async (classId: string, className: string) => {
    const collected: QrStudent[] = [];
    let offset = 0;

    while (true) {
      const { data, error } = await getSupabase().rpc("rpc_list_student_qr_status", {
        p_class_id: classId,
        p_limit: 500,
        p_offset: offset,
      });
      if (error) throw error;
      const payload = data as QrPayload | null;
      if (!payload?.success) throw new Error(payload?.message ?? "Daftar siswa kelas gagal dimuat.");
      collected.push(...payload.data.students);
      if (collected.length >= payload.data.total || payload.data.students.length === 0) break;
      offset += 500;
    }

    if (collected.length === 0) throw new Error("Kelas ini belum memiliki siswa aktif.");
    if (collected.length > 1000) throw new Error("Maksimal 1000 siswa per cetak kelas.");

    const { data, error } = await getSupabase().rpc("rpc_bulk_issue_qr_tokens", {
      p_student_ids: collected.map((student) => student.student_id),
      p_mode: "reissue_all",
      p_idempotency_key: newUuid(),
    });
    if (error) throw error;

    const result = unwrapRpc<{
      issued: IssuedRow[];
      failed: Array<{ student_id: string; reason: string }>;
      issued_count: number;
      failed_count: number;
    }>(data);

    await queryClient.invalidateQueries({ queryKey: ["qr-status"] });

    if (result.issued.length === 0) {
      throw new Error("Tidak ada kartu yang berhasil dibuat.");
    }

    setNotice(
      `${result.issued_count} kartu ${className} dibuat${result.failed_count > 0 ? `, ${result.failed_count} gagal` : ""}.`,
    );
    setActionError(null);
    openCards(result.issued.map((row) => ({ ...row, class_id: classId })));
  };

  const revokeMutation = useMutation({
    mutationFn: async ({ student, reason }: { student: QrStudent; reason: string }) => {
      if (!student.token_id) throw new Error("Token tidak ditemukan.");
      const { data, error } = await getSupabase().rpc("rpc_revoke_qr_token", {
        p_token_id: student.token_id,
        p_reason: reason,
        p_idempotency_key: newUuid(),
      });
      if (error) throw error;
      unwrapRpc<{ token_id: string }>(data);
    },
    onSuccess: async (_result, variables) => {
      await queryClient.invalidateQueries({ queryKey: ["qr-status"] });
      setNotice(`Token QR ${variables.student.full_name} dicabut.`);
      setActionError(null);
      setRevokeTarget(null);
    },
    onError: (error) => {
      setActionError(error instanceof Error ? error.message : "Token QR gagal dicabut.");
    },
  });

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

  return (
    <section className="page-content qr-page">
      <header className="page-heading">
        <div>
          <p className="eyebrow">QR SISWA</p>
          <h1>Kartu QR</h1>
          <p className="muted">
            Token mentah hanya muncul saat diterbitkan. Cetak ulang akan mencabut token lama dan membuat token baru.
          </p>
        </div>
        <div className="panel-actions">
          <button
            type="button"
            className="button-quiet"
            onClick={() => setClassPrintOpen(true)}
            disabled={bulkMutation.isPending || (classesQuery.data ?? []).length === 0}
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
            disabled={bulkMutation.isPending}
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
            <p className="muted">{total} siswa aktif pada tahun ajaran ini.</p>
          </div>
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
            <ul className="qr-list">
              {rows.map((student) => (
                <li key={student.student_id}>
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
                    <button
                      type="button"
                      className="button-outline button-compact"
                      onClick={() => issueMutation.mutate(student)}
                      disabled={issueMutation.isPending || bulkMutation.isPending}
                    >
                      <Plus size={14} aria-hidden="true" /> {student.has_active_token ? "Cetak ulang" : "Terbitkan"}
                    </button>
                    {student.has_active_token ? (
                      <button
                        type="button"
                        className="button-quiet button-compact"
                        onClick={() => setRevokeTarget(student)}
                      >
                        Cabut
                      </button>
                    ) : null}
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
        schoolName={CARD_SCHOOL_NAME}
      />
      <DeleteDialog
        open={revokeTarget !== null}
        onClose={() => setRevokeTarget(null)}
        title="Cabut token QR"
        description={
          revokeTarget
            ? `Token QR ${revokeTarget.full_name} akan dicabut. Kartu lama tidak dapat dipakai lagi.`
            : ""
        }
        confirmLabel="Cabut token"
        onConfirm={async (reason) => {
          if (!revokeTarget) return;
          await revokeMutation.mutateAsync({ student: revokeTarget, reason });
        }}
      />
    </section>
  );
}

