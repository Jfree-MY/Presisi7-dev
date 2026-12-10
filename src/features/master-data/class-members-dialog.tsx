import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Search, Trash2, Upload, UserPlus, Users } from "lucide-react";
import { Modal } from "../../components/ui/modal";
import { getSupabase } from "../../lib/supabase";
import { unwrapRpc } from "../../lib/rpc";
import { useDebouncedValue } from "../../lib/use-debounced-value";
import { newUuid } from "../../lib/uuid";

type MemberRow = {
  student_id: string;
  students: {
    id: string;
    nis: string;
    full_name: string;
    is_active: boolean;
    user_id: string | null;
  } | null;
};

type SearchEnrollment = {
  is_active: boolean;
  class_id: string;
  academic_year_id: string;
  classes: { name: string } | null;
};

type SearchStudent = {
  id: string;
  nis: string;
  full_name: string;
  is_active: boolean;
  student_enrollments: SearchEnrollment[] | null;
};

function currentEnrollment(student: SearchStudent, academicYearId: string): SearchEnrollment | null {
  return (
    student.student_enrollments?.find(
      (enrollment) => enrollment.is_active && enrollment.academic_year_id === academicYearId,
    ) ?? null
  );
}

type Props = {
  open: boolean;
  onClose: () => void;
  classId: string | null;
  className: string;
  academicYearId: string;
  onAddMembers: () => void;
  onMembersChanged: (message: string) => void;
};

export function ClassMembersDialog({
  open,
  onClose,
  classId,
  className,
  academicYearId,
  onAddMembers,
  onMembersChanged,
}: Props) {
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [isRemoving, setIsRemoving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [nisSearch, setNisSearch] = useState("");
  const [pendingStudentId, setPendingStudentId] = useState<string | null>(null);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [searchNotice, setSearchNotice] = useState<string | null>(null);
  const debouncedNis = useDebouncedValue(nisSearch.trim(), 300);

  const query = useQuery({
    queryKey: ["class-members", classId ?? "none", academicYearId],
    enabled: open && Boolean(classId) && Boolean(academicYearId),
    queryFn: async () => {
      const { data, error: loadError } = await getSupabase()
        .from("student_enrollments")
        .select("student_id, students!inner(id,nis,full_name,is_active,user_id)")
        .eq("class_id", classId ?? "")
        .eq("academic_year_id", academicYearId)
        .eq("is_active", true)
        .order("student_id");
      if (loadError) throw loadError;
      const rows = (data ?? []) as unknown as MemberRow[];
      return rows
        .filter((row) => row.students)
        .map((row) => row.students!)
        .sort((a, b) => a.full_name.localeCompare(b.full_name, "id"));
    },
  });

  const searchQuery = useQuery({
    queryKey: ["class-member-search", debouncedNis, classId ?? "none", academicYearId],
    enabled: open && Boolean(classId) && debouncedNis.length > 0,
    queryFn: async (): Promise<SearchStudent[]> => {
      const { data, error: loadError } = await getSupabase()
        .from("students")
        .select(
          "id,nis,full_name,is_active,student_enrollments(is_active,class_id,academic_year_id,classes(name))",
        )
        .ilike("nis", `%${debouncedNis}%`)
        .order("nis")
        .limit(12);
      if (loadError) throw loadError;
      const term = debouncedNis.toLowerCase();
      return ((data ?? []) as unknown as SearchStudent[]).sort((left, right) => {
        const leftExact = left.nis.toLowerCase() === term ? 0 : 1;
        const rightExact = right.nis.toLowerCase() === term ? 0 : 1;
        return leftExact - rightExact || left.nis.localeCompare(right.nis);
      });
    },
  });

  const addStudent = async (student: SearchStudent) => {
    if (!classId) return;
    setPendingStudentId(student.id);
    setSearchError(null);
    setSearchNotice(null);
    try {
      const { data, error: rpcError } = await getSupabase().rpc("rpc_enroll_students", {
        p_student_ids: [student.id],
        p_class_id: classId,
        p_academic_year_id: academicYearId,
        p_idempotency_key: newUuid(),
      });
      if (rpcError) throw rpcError;
      const result = unwrapRpc<{
        enrolled_count: number;
        updated_count: number;
        skipped: { reason?: string }[];
        skipped_count: number;
      }>(data);

      if (result.enrolled_count + result.updated_count === 0) {
        throw new Error(result.skipped[0]?.reason ?? "Siswa tidak dapat dimasukkan ke kelas.");
      }

      await Promise.all([query.refetch(), searchQuery.refetch()]);
      setSearchNotice(`${student.full_name} berhasil dimasukkan ke ${className}.`);
      onMembersChanged(`${student.full_name} dimasukkan ke ${className}.`);
    } catch (addError) {
      setSearchError(
        addError instanceof Error ? addError.message : "Siswa gagal dimasukkan ke kelas.",
      );
    } finally {
      setPendingStudentId(null);
    }
  };

  const members = query.data ?? [];
  const searchResults = searchQuery.data ?? [];
  const allSelected = members.length > 0 && members.every((member) => selectedIds.has(member.id));
  const someSelected = selectedIds.size > 0 && !allSelected;

  const toggleMember = (id: string) => {
    setSelectedIds((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleAll = () => {
    setSelectedIds((current) => {
      if (allSelected) return new Set();
      const next = new Set(current);
      for (const member of members) next.add(member.id);
      return next;
    });
  };

  const removeSelected = async () => {
    if (!classId || selectedIds.size === 0) return;
    setIsRemoving(true);
    setError(null);
    try {
      const { data, error: rpcError } = await getSupabase().rpc(
        "rpc_remove_students_from_class",
        {
          p_student_ids: [...selectedIds],
          p_class_id: classId,
          p_academic_year_id: academicYearId,
          p_idempotency_key: newUuid(),
        },
      );
      if (rpcError) throw rpcError;
      const result = unwrapRpc<{ removed_count: number; missing_count: number }>(data);
      setSelectedIds(new Set());
      await query.refetch();
      onMembersChanged(
        `${result.removed_count} siswa dikeluarkan dari ${className}.${result.missing_count > 0 ? ` ${result.missing_count} siswa tidak ditemukan.` : ""}`,
      );
    } catch (removeError) {
      setError(removeError instanceof Error ? removeError.message : "Siswa gagal dikeluarkan dari kelas.");
    } finally {
      setIsRemoving(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={() => {
        setSelectedIds(new Set());
        setNisSearch("");
        setSearchError(null);
        setSearchNotice(null);
        onClose();
      }}
      title={`Anggota ${className}`}
      description={`${members.length} siswa terdaftar pada kelas ini di tahun ajaran aktif.`}
    >
      <div className="import-body">
        <div className="panel-actions">
          <button type="button" className="button-outline button-compact" onClick={onAddMembers}>
            <Upload size={14} aria-hidden="true" /> Impor grup
          </button>
          {selectedIds.size > 0 ? (
            <button
              type="button"
              className="button-danger button-compact"
              onClick={() => void removeSelected()}
              disabled={isRemoving}
            >
              <Trash2 size={14} aria-hidden="true" />
              {isRemoving ? "Mengeluarkan..." : `Keluarkan ${selectedIds.size} siswa`}
            </button>
          ) : null}
        </div>

        <div className="member-add">
          <div className="member-add-head">
            <strong>Tambah siswa lewat NIS</strong>
            <span className="muted">Cari NIS, lalu tambahkan ke {className}.</span>
          </div>
          <label className="search-input" htmlFor="member-nis-search">
            <Search size={16} aria-hidden="true" />
            <input
              id="member-nis-search"
              type="search"
              value={nisSearch}
              onChange={(event) => {
                setNisSearch(event.target.value);
                setSearchError(null);
                setSearchNotice(null);
              }}
              placeholder="Ketik NIS siswa"
              autoComplete="off"
              disabled={!classId}
            />
          </label>

          {searchNotice ? (
            <p className="alert-success" role="status">{searchNotice}</p>
          ) : null}
          {searchError ? (
            <p className="alert-error" role="alert">{searchError}</p>
          ) : null}

          {debouncedNis.length === 0 ? (
            <p className="field-hint">Hasil pencarian muncul setelah NIS diketik.</p>
          ) : searchQuery.isLoading ? (
            <p className="loading-block">Mencari siswa...</p>
          ) : searchQuery.isError ? (
            <div className="inline-error" role="alert">
              <p>Pencarian siswa gagal.</p>
              <button type="button" className="button-quiet" onClick={() => void searchQuery.refetch()}>
                Coba lagi
              </button>
            </div>
          ) : searchResults.length === 0 ? (
            <p className="field-hint">NIS "{debouncedNis}" tidak ditemukan.</p>
          ) : (
            <ul className="member-search-results">
              {searchResults.map((student) => {
                const enrollment = currentEnrollment(student, academicYearId);
                const inThisClass = enrollment?.class_id === classId;
                const isPending = pendingStudentId === student.id;
                const classLabel = enrollment
                  ? `Kelas ${enrollment.classes?.name ?? "-"}`
                  : "Belum ditetapkan";
                const actionLabel = !student.is_active
                  ? "Nonaktif"
                  : inThisClass
                    ? "Sudah di kelas"
                    : enrollment
                      ? "Sudah di kelas lain"
                      : isPending
                        ? "Menambah..."
                        : "Tambah";
                return (
                  <li key={student.id}>
                    <div className="member-result-identity">
                      <strong>{student.full_name}</strong>
                      <span>NIS {student.nis} · {classLabel}</span>
                    </div>
                    <button
                      type="button"
                      className="button-outline button-compact"
                      onClick={() => void addStudent(student)}
                      disabled={pendingStudentId !== null || !student.is_active || Boolean(enrollment)}
                    >
                      <UserPlus size={14} aria-hidden="true" /> {actionLabel}
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        {query.isLoading ? (
          <p className="loading-block">Memuat anggota kelas...</p>
        ) : query.isError ? (
          <div className="inline-error" role="alert">
            <p>Anggota kelas gagal dimuat.</p>
            <button type="button" className="button-quiet" onClick={() => void query.refetch()}>
              Coba lagi
            </button>
          </div>
        ) : members.length === 0 ? (
          <div className="empty-panel empty-panel-compact">
            <Users size={24} aria-hidden="true" />
            <h3>Belum ada anggota</h3>
            <p className="muted">Gunakan tombol Tambah anggota atau Impor grup untuk memasukkan siswa.</p>
          </div>
        ) : (
          <div className="table-scroll">
            <table className="account-table">
              <thead>
                <tr>
                  <th scope="col">
                    <input
                      type="checkbox"
                      className="row-check"
                      checked={allSelected}
                      ref={(element) => {
                        if (element) element.indeterminate = someSelected;
                      }}
                      onChange={toggleAll}
                      aria-label="Pilih semua anggota kelas"
                    />
                  </th>
                  <th scope="col">NIS</th>
                  <th scope="col">Nama</th>
                  <th scope="col">Akun</th>
                  <th scope="col">Siswa</th>
                </tr>
              </thead>
              <tbody>
                {members.map((member) => (
                  <tr key={member.id}>
                    <td>
                      <input
                        type="checkbox"
                        className="row-check"
                        checked={selectedIds.has(member.id)}
                        onChange={() => toggleMember(member.id)}
                        aria-label={`Pilih ${member.full_name}`}
                      />
                    </td>
                    <td>{member.nis}</td>
                    <th scope="row">{member.full_name}</th>
                    <td>{member.user_id ? "Terhubung" : "Tanpa akun"}</td>
                    <td>{member.is_active ? "Aktif" : "Nonaktif"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {error ? <p className="alert-error" role="alert">{error}</p> : null}

        <div className="modal-actions">
          <button type="button" className="button-primary" onClick={onClose}>Tutup</button>
        </div>
      </div>
    </Modal>
  );
}
