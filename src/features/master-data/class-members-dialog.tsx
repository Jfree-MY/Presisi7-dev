import { useQuery } from "@tanstack/react-query";
import { Users } from "lucide-react";
import { Modal } from "../../components/ui/modal";
import { getSupabase } from "../../lib/supabase";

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

type Props = {
  open: boolean;
  onClose: () => void;
  classId: string | null;
  className: string;
  academicYearId: string;
};

export function ClassMembersDialog({ open, onClose, classId, className, academicYearId }: Props) {
  const query = useQuery({
    queryKey: ["class-members", classId ?? "none", academicYearId],
    enabled: open && Boolean(classId) && Boolean(academicYearId),
    queryFn: async () => {
      const { data, error } = await getSupabase()
        .from("student_enrollments")
        .select("student_id, students!inner(id,nis,full_name,is_active,user_id)")
        .eq("class_id", classId ?? "")
        .eq("academic_year_id", academicYearId)
        .eq("is_active", true)
        .order("student_id");
      if (error) throw error;
      const rows = (data ?? []) as unknown as MemberRow[];
      return rows
        .filter((row) => row.students)
        .map((row) => row.students!)
        .sort((a, b) => a.full_name.localeCompare(b.full_name, "id"));
    },
  });

  const members = query.data ?? [];

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={`Anggota ${className}`}
      description={`${members.length} siswa terdaftar pada kelas ini di tahun ajaran aktif.`}
    >
      <div className="import-body">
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
            <p className="muted">Gunakan Impor grup untuk memasukkan siswa ke kelas ini.</p>
          </div>
        ) : (
          <div className="table-scroll">
            <table className="account-table">
              <thead>
                <tr>
                  <th scope="col">NIS</th>
                  <th scope="col">Nama</th>
                  <th scope="col">Akun</th>
                  <th scope="col">Siswa</th>
                </tr>
              </thead>
              <tbody>
                {members.map((member) => (
                  <tr key={member.id}>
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

        <div className="modal-actions">
          <button type="button" className="button-primary" onClick={onClose}>Tutup</button>
        </div>
      </div>
    </Modal>
  );
}
