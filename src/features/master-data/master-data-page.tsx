import { newUuid } from "../../lib/uuid";
import { useEffect, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  FileSpreadsheet,
  GraduationCap,
  LockKeyhole,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  Upload,
  UserPlus,
  Users,
} from "lucide-react";
import { getSupabase } from "../../lib/supabase";
import { unwrapRpc } from "../../lib/rpc";
import { useDebouncedValue } from "../../lib/use-debounced-value";
import { useMasterData, type StaffRow, type StudentRow } from "./queries";
import { AcademicYearDialog } from "./academic-year-dialog";
import { ClassDialog } from "./class-dialog";
import { StudentDialog } from "./student-dialog";
import { StudentStatusDialog } from "./student-status-dialog";
import { WaliDialog } from "./wali-dialog";
import { WaliImportDialog } from "./wali-import-dialog";
import { StudentImportDialog } from "./student-import-dialog";
import { DeleteDialog } from "./delete-dialog";
import { CredentialsDialog, type CredentialRow } from "./credentials-dialog";

const dateFormatter = new Intl.DateTimeFormat("id-ID", {
  day: "numeric",
  month: "long",
  year: "numeric",
  timeZone: "UTC",
});

function formatDate(value: string): string {
  return dateFormatter.format(new Date(`${value}T00:00:00Z`));
}

export function MasterDataPage() {
  const [search, setSearch] = useState("");
  const [classFilter, setClassFilter] = useState("");
  const [pageSize, setPageSize] = useState(30);
  const [page, setPage] = useState(1);
  const [yearDialogOpen, setYearDialogOpen] = useState(false);
  const [classDialogOpen, setClassDialogOpen] = useState(false);
  const [studentDialogOpen, setStudentDialogOpen] = useState(false);
  const [editStudent, setEditStudent] = useState<StudentRow | null>(null);
  const [waliDialogOpen, setWaliDialogOpen] = useState(false);
  const [waliImportOpen, setWaliImportOpen] = useState(false);
  const [studentImportOpen, setStudentImportOpen] = useState(false);
  const [statusStudent, setStatusStudent] = useState<StudentRow | null>(null);
  const [deleteClassTarget, setDeleteClassTarget] = useState<{ id: string; name: string } | null>(null);
  const [deleteWaliTarget, setDeleteWaliTarget] = useState<StaffRow | null>(null);
  const [deleteStudentsTarget, setDeleteStudentsTarget] = useState<StudentRow[] | null>(null);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [credentials, setCredentials] = useState<CredentialRow[]>([]);
  const [credentialFailures, setCredentialFailures] = useState<Array<{ label: string; reason: string }>>([]);
  const [credentialsOpen, setCredentialsOpen] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const debouncedSearch = useDebouncedValue(search);
  const queryClient = useQueryClient();

  const data = useMasterData({
    search: debouncedSearch,
    classId: classFilter || null,
    page,
    pageSize,
  });

  const activeYear = data.activeYear;
  const totalPages = Math.max(1, Math.ceil(data.studentsTotal / pageSize));

  useEffect(() => {
    setPage(1);
  }, [debouncedSearch, classFilter, pageSize]);

  useEffect(() => {
    setSelectedIds(new Set());
  }, [debouncedSearch, classFilter, pageSize, page]);

  useEffect(() => {
    if (page > totalPages) setPage(totalPages);
  }, [page, totalPages]);

  useEffect(() => {
    if (!data.classesLoading && classFilter && !data.classes.some((item) => item.id === classFilter)) {
      setClassFilter("");
    }
  }, [classFilter, data.classes, data.classesLoading]);

  const activateMutation = useMutation({
    mutationFn: async (academicYearId: string) => {
      const { data: response, error } = await getSupabase().rpc("rpc_activate_academic_year", {
        p_academic_year_id: academicYearId,
        p_idempotency_key: newUuid(),
      });
      if (error) throw error;
      return unwrapRpc<{ id: string; name: string }>(response);
    },
    onSuccess: (result) => {
      setActionError(null);
      setNotice(`Tahun ajaran ${result.name} sekarang aktif.`);
      void queryClient.invalidateQueries({ queryKey: ["academic-years"] });
      void queryClient.invalidateQueries({ queryKey: ["classes"] });
      void queryClient.invalidateQueries({ queryKey: ["enrollments"] });
      void queryClient.invalidateQueries({ queryKey: ["students"] });
    },
    onError: (error) => {
      setActionError(error instanceof Error ? error.message : "Tahun ajaran gagal diaktifkan.");
    },
  });

  const classById = new Map(data.classes.map((item) => [item.id, item.name]));
  const staffById = new Map(data.staff.map((item) => [item.id, item.full_name]));
  const enrollmentByStudent = data.enrollmentByStudent;
  const allSelected = data.students.length > 0 && data.students.every((student) => selectedIds.has(student.id));
  const someSelected = selectedIds.size > 0 && !allSelected;
  const rangeStart = data.studentsTotal === 0 ? 0 : (page - 1) * pageSize + 1;
  const rangeEnd = Math.min(page * pageSize, data.studentsTotal);

  const toggleStudent = (studentId: string) => {
    setSelectedIds((current) => {
      const next = new Set(current);
      if (next.has(studentId)) next.delete(studentId);
      else next.add(studentId);
      return next;
    });
  };

  const toggleAllOnPage = () => {
    setSelectedIds((current) => {
      const next = new Set(current);
      if (allSelected) {
        for (const student of data.students) next.delete(student.id);
      } else {
        for (const student of data.students) next.add(student.id);
      }
      return next;
    });
  };

  const handleDeleteClass = async (reason: string) => {
    if (!deleteClassTarget) return;
    const { data: response, error } = await getSupabase().rpc("rpc_delete_class", {
      p_class_id: deleteClassTarget.id,
      p_reason: reason,
      p_idempotency_key: newUuid(),
    });
    if (error) throw error;
    unwrapRpc<{ id: string }>(response);
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["classes"] }),
      queryClient.invalidateQueries({ queryKey: ["enrollments"] }),
      queryClient.invalidateQueries({ queryKey: ["students"] }),
    ]);
    setNotice(`Kelas ${deleteClassTarget.name} dihapus.`);
    setDeleteClassTarget(null);
  };

  const handleDeleteWali = async (reason: string) => {
    if (!deleteWaliTarget) return;
    const { data: response, error } = await getSupabase().rpc("rpc_deactivate_wali_kelas", {
      p_profile_id: deleteWaliTarget.id,
      p_reason: reason,
      p_idempotency_key: newUuid(),
    });
    if (error) throw error;
    const result = unwrapRpc<{ classes_unassigned: number }>(response);
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["staff", "wali_kelas"] }),
      queryClient.invalidateQueries({ queryKey: ["classes"] }),
    ]);
    setNotice(
      `Wali kelas ${deleteWaliTarget.full_name} dihapus dari daftar aktif. ${result.classes_unassigned} kelas dilepas.`,
    );
    setDeleteWaliTarget(null);
  };

  const handleDeleteStudents = async (reason: string) => {
    if (!deleteStudentsTarget) return;
    const ids = deleteStudentsTarget.map((student) => student.id);
    const { data: response, error } = await getSupabase().rpc("rpc_delete_students", {
      p_student_ids: ids,
      p_reason: reason,
      p_idempotency_key: newUuid(),
    });
    if (error) throw error;
    const result = unwrapRpc<{ deleted_count: number; skipped_count: number }>(response);
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["students"] }),
      queryClient.invalidateQueries({ queryKey: ["enrollments"] }),
      queryClient.invalidateQueries({ queryKey: ["classes"] }),
    ]);
    setSelectedIds(new Set());
    setPage(1);
    if (result.skipped_count > 0) {
      setActionError(
        `${result.deleted_count} siswa dihapus, ${result.skipped_count} dilewati karena memiliki riwayat atau token QR.`,
      );
    } else {
      setNotice(`${result.deleted_count} siswa dihapus.`);
    }
    setDeleteStudentsTarget(null);
  };

  const handleWaliCreated = (credential: CredentialRow) => {
    setCredentials([credential]);
    setCredentialFailures([]);
    setCredentialsOpen(true);
    setNotice(`Akun wali kelas ${credential.full_name} dibuat.`);
  };

  if (data.roleLoading) {
    return (
      <section className="page-content master-page" aria-busy="true">
        <div className="loading-block">Memeriksa akses akun...</div>
      </section>
    );
  }

  if (data.roleError) {
    return (
      <section className="page-content master-page">
        <div className="panel error-panel" role="alert">
          <AlertTriangle size={22} aria-hidden="true" />
          <div>
            <h1>Akses gagal diperiksa</h1>
            <p>Muat ulang halaman atau hubungi administrator sistem bila masalah berlanjut.</p>
          </div>
        </div>
      </section>
    );
  }

  if (!data.isAllowed) {
    return (
      <section className="page-content master-page">
        <header className="page-heading">
          <div>
            <p className="eyebrow">DATA MASTER</p>
            <h1>Struktur sekolah</h1>
            <p className="muted">Tahun ajaran, wali kelas, kelas, dan data siswa.</p>
          </div>
        </header>
        <div className="panel empty-panel">
          <LockKeyhole size={26} aria-hidden="true" />
          <h2>Akses data master dibatasi</h2>
          <p className="muted">
            Halaman ini hanya untuk admin dan petugas TU. Akun Anda tetap dapat memakai fitur lain sesuai role.
          </p>
        </div>
      </section>
    );
  }

  const isAdmin = data.role === "admin";

  return (
    <section className="page-content master-page">
      <header className="page-heading">
        <div>
          <p className="eyebrow">DATA MASTER</p>
          <h1>Struktur sekolah</h1>
          <p className="muted">
            Urutan kerja: tahun ajaran, wali kelas, kelas, lalu siswa.
          </p>
        </div>
        <button type="button" className="button-outline" onClick={() => setYearDialogOpen(true)}>
          <Plus size={16} aria-hidden="true" /> Tambah tahun ajaran
        </button>
      </header>

      {notice ? <p className="alert-success" role="status">{notice}</p> : null}
      {actionError ? <p className="alert-error" role="alert">{actionError}</p> : null}

      {data.yearsLoading ? (
        <div className="loading-block">Memuat tahun ajaran...</div>
      ) : data.yearsError ? (
        <div className="panel error-panel" role="alert">
          <AlertTriangle size={20} aria-hidden="true" />
          <div>
            <h2>Tahun ajaran gagal dimuat</h2>
            <p>{data.yearsError instanceof Error ? data.yearsError.message : "Terjadi kesalahan jaringan."}</p>
            <button type="button" className="button-quiet" onClick={() => void data.refetchYears()}>
              <RefreshCw size={15} aria-hidden="true" /> Coba lagi
            </button>
          </div>
        </div>
      ) : activeYear ? (
        <article className="year-card">
          <div className="year-card-main">
            <p className="eyebrow">TAHUN AJARAN AKTIF</p>
            <h2>{activeYear.name}</h2>
            <p className="year-range">
              {formatDate(activeYear.start_date)} sampai {formatDate(activeYear.end_date)}
            </p>
          </div>
          <dl className="year-stats">
            <div>
              <dt>Kelas</dt>
              <dd>{data.classes.length}</dd>
            </div>
            <div>
              <dt>Siswa di kelas</dt>
              <dd>{data.studentCount}</dd>
            </div>
          </dl>
        </article>
      ) : (
        <div className="panel empty-panel">
          <CalendarDays size={26} aria-hidden="true" />
          <h2>Belum ada tahun ajaran aktif</h2>
          <p className="muted">
            Buat tahun ajaran dan aktifkan agar wali kelas, kelas, serta siswa dapat disusun.
          </p>
          <button type="button" className="button-primary" onClick={() => setYearDialogOpen(true)}>
            Buat tahun ajaran pertama
          </button>
        </div>
      )}

      {data.years.some((year) => !year.is_active) ? (
        <section className="panel year-history" aria-labelledby="year-history-title">
          <div className="panel-head">
            <div>
              <h2 id="year-history-title">Riwayat tahun ajaran</h2>
              <p className="muted">Aktifkan tahun lain bila perlu melanjutkan periode sebelumnya.</p>
            </div>
          </div>
          <ul className="year-history-list">
            {data.years.filter((year) => !year.is_active).map((year) => (
              <li key={year.id}>
                <div>
                  <strong>{year.name}</strong>
                  <span>{formatDate(year.start_date)} sampai {formatDate(year.end_date)}</span>
                </div>
                <button
                  type="button"
                  className="button-quiet"
                  onClick={() => activateMutation.mutate(year.id)}
                  disabled={activateMutation.isPending}
                >
                  {activateMutation.isPending ? "Mengaktifkan..." : "Aktifkan"}
                </button>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <section className="panel" aria-labelledby="wali-title">
        <div className="panel-head">
          <div>
            <h2 id="wali-title">Wali kelas</h2>
            <p className="muted">
              {data.staff.length} wali kelas aktif. Buat akun sebelum memilih wali pada kelas.
            </p>
          </div>
          {isAdmin ? (
            <div className="panel-actions">
              <button type="button" className="button-quiet button-compact" onClick={() => setWaliImportOpen(true)}>
                <Upload size={15} aria-hidden="true" /> Impor .xlsx
              </button>
              <button type="button" className="button-outline button-compact" onClick={() => setWaliDialogOpen(true)}>
                <UserPlus size={15} aria-hidden="true" /> Wali
              </button>
            </div>
          ) : null}
        </div>

        {data.staff.length === 0 ? (
          <div className="empty-panel empty-panel-compact">
            <UserPlus size={24} aria-hidden="true" />
            <h3>Belum ada wali kelas</h3>
            <p className="muted">
              {isAdmin
                ? "Tambahkan akun wali kelas satu per satu atau impor dari file .xlsx."
                : "Admin belum membuat akun wali kelas untuk tahun ajaran ini."}
            </p>
          </div>
        ) : (
          <ul className="wali-list">
            {data.staff.map((person) => (
              <li key={person.id}>
                <div className="wali-identity">
                  <strong>{person.full_name}</strong>
                  <span>{person.email ?? "Email tidak tersedia"}</span>
                </div>
                <span className="count-pill">{person.homeroom_class_count} kelas</span>
                {isAdmin ? (
                  <button
                    type="button"
                    className="icon-button danger-icon"
                    aria-label={`Hapus wali kelas ${person.full_name}`}
                    onClick={() => setDeleteWaliTarget(person)}
                  >
                    <Trash2 size={16} aria-hidden="true" />
                  </button>
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </section>

      <div className="master-grid">
        <section className="panel" aria-labelledby="classes-title">
          <div className="panel-head">
            <div>
              <h2 id="classes-title">Kelas</h2>
              <p className="muted">
                {activeYear ? `${data.classes.length} kelas pada tahun ajaran aktif.` : "Membutuhkan tahun ajaran aktif."}
              </p>
            </div>
            {activeYear ? (
              <button type="button" className="button-outline button-compact" onClick={() => setClassDialogOpen(true)}>
                <Plus size={15} aria-hidden="true" /> Kelas
              </button>
            ) : null}
          </div>

          {!activeYear ? (
            <p className="hint-block">Aktifkan tahun ajaran untuk mulai menambah kelas.</p>
          ) : data.classesLoading ? (
            <p className="loading-block">Memuat kelas...</p>
          ) : data.classesError ? (
            <div className="inline-error" role="alert">
              <p>Kelas gagal dimuat.</p>
              <button type="button" className="button-quiet" onClick={() => void data.refetchClasses()}>
                Coba lagi
              </button>
            </div>
          ) : data.classes.length === 0 ? (
            <div className="empty-panel empty-panel-compact">
              <GraduationCap size={24} aria-hidden="true" />
              <h3>Belum ada kelas</h3>
              <p className="muted">Tambahkan kelas pertama dan pilih wali kelasnya.</p>
              <button type="button" className="button-primary" onClick={() => setClassDialogOpen(true)}>
                Tambah kelas
              </button>
            </div>
          ) : (
            <ul className="class-list">
              {data.classes.map((item) => (
                <li key={item.id}>
                  <span className="class-grade">Tingkat {item.grade_level}</span>
                  <div className="class-identity">
                    <strong>{item.name}</strong>
                    <span>
                      {item.homeroom_teacher_id
                        ? `Wali: ${staffById.get(item.homeroom_teacher_id) ?? "tidak ditemukan"}`
                        : "Wali kelas belum ditentukan"}
                    </span>
                  </div>
                  <div className="class-actions">
                    <span className="count-pill">{data.classStudentCounts.get(item.id) ?? 0} siswa</span>
                    <button
                      type="button"
                      className="icon-button danger-icon"
                      aria-label={`Hapus kelas ${item.name}`}
                      onClick={() => setDeleteClassTarget({ id: item.id, name: item.name })}
                    >
                      <Trash2 size={15} aria-hidden="true" />
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="panel" aria-labelledby="students-title">
          <div className="panel-head">
            <div>
              <h2 id="students-title">Siswa</h2>
              <p className="muted">Filter per kelas, lalu pilih jumlah baris yang ditampilkan.</p>
            </div>
            <div className="panel-actions">
              <button
                type="button"
                className="button-quiet button-compact"
                onClick={() => setStudentImportOpen(true)}
                disabled={!activeYear}
              >
                <Upload size={15} aria-hidden="true" /> Impor
              </button>
              <button type="button" className="button-outline button-compact" onClick={() => { setEditStudent(null); setStudentDialogOpen(true); }}>
                <Plus size={15} aria-hidden="true" /> Siswa
              </button>
            </div>
          </div>

          <div className="student-toolbar">
            <div className="form-field">
              <label className="field-label" htmlFor="student-search">Cari siswa</label>
              <div className="search-input">
                <Search size={16} aria-hidden="true" />
                <input
                  id="student-search"
                  type="search"
                  placeholder="Nama atau NIS"
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                />
              </div>
            </div>
            <div className="form-field">
              <label className="field-label" htmlFor="class-filter">Kelas</label>
              <select
                id="class-filter"
                value={classFilter}
                onChange={(event) => setClassFilter(event.target.value)}
              >
                <option value="">Semua kelas</option>
                {data.classes.map((item) => (
                  <option key={item.id} value={item.id}>{item.name}</option>
                ))}
              </select>
            </div>
            <div className="form-field">
              <label className="field-label" htmlFor="page-size">Baris</label>
              <select
                id="page-size"
                value={pageSize}
                onChange={(event) => setPageSize(Number(event.target.value))}
              >
                <option value={30}>30</option>
                <option value={50}>50</option>
                <option value={100}>100</option>
              </select>
            </div>
          </div>

          {selectedIds.size > 0 ? (
            <div className="bulk-bar">
              <span>{selectedIds.size} siswa dipilih</span>
              <button
                type="button"
                className="button-danger button-compact"
                onClick={() =>
                  setDeleteStudentsTarget(
                    data.students.filter((student) => selectedIds.has(student.id)),
                  )
                }
              >
                <Trash2 size={14} aria-hidden="true" /> Hapus terpilih
              </button>
            </div>
          ) : null}

          {data.studentsLoading ? (
            <p className="loading-block">Memuat siswa...</p>
          ) : data.studentsError ? (
            <div className="inline-error" role="alert">
              <p>Siswa gagal dimuat.</p>
              <button type="button" className="button-quiet" onClick={() => void data.refetchStudents()}>
                Coba lagi
              </button>
            </div>
          ) : data.students.length === 0 ? (
            <div className="empty-panel empty-panel-compact">
              <Users size={24} aria-hidden="true" />
              <h3>
                {debouncedSearch || classFilter ? "Tidak ada siswa yang cocok" : "Belum ada siswa"}
              </h3>
              <p className="muted">
                {debouncedSearch || classFilter
                  ? "Coba kata kunci lain atau pilih kelas yang berbeda."
                  : "Tambahkan siswa pertama atau impor dari file .xlsx."}
              </p>
              {debouncedSearch || classFilter ? (
                <button
                  type="button"
                  className="button-quiet"
                  onClick={() => {
                    setSearch("");
                    setClassFilter("");
                  }}
                >
                  Reset filter
                </button>
              ) : (
                <div className="panel-actions">
                  <button type="button" className="button-primary" onClick={() => { setEditStudent(null); setStudentDialogOpen(true); }}>
                    Tambah siswa
                  </button>
                  <button
                    type="button"
                    className="button-outline"
                    onClick={() => setStudentImportOpen(true)}
                    disabled={!activeYear}
                  >
                    <FileSpreadsheet size={15} aria-hidden="true" /> Impor .xlsx
                  </button>
                </div>
              )}
            </div>
          ) : (
            <>
              <label className="form-check select-all">
                <input
                  type="checkbox"
                  checked={allSelected}
                  ref={(element) => {
                    if (element) element.indeterminate = someSelected;
                  }}
                  onChange={toggleAllOnPage}
                />
                <span>Pilih semua di halaman ini</span>
              </label>
              <ul className="student-list">
                {data.students.map((student) => {
                  const classId = enrollmentByStudent.get(student.id);
                  return (
                    <li key={student.id}>
                      <label className="row-check-label">
                        <input
                          type="checkbox"
                          className="row-check"
                          checked={selectedIds.has(student.id)}
                          onChange={() => toggleStudent(student.id)}
                          aria-label={`Pilih ${student.full_name}`}
                        />
                      </label>
                      <div className="student-identity">
                        <strong>{student.full_name}</strong>
                        <span>NIS {student.nis}</span>
                      </div>
                      <span className="student-class">
                        {classId ? classById.get(classId) ?? "Kelas tidak ditemukan" : "Belum ada kelas"}
                      </span>
                      <span className={student.is_active ? "status-pill status-active" : "status-pill status-inactive"}>
                        {student.is_active ? "Aktif" : "Nonaktif"}
                      </span>
                      <div className="row-actions">
                        <button
                          type="button"
                          className="icon-button"
                          aria-label={`Edit siswa ${student.full_name}`}
                          onClick={() => {
                            setStudentDialogOpen(false);
                            setEditStudent(student);
                          }}
                        >
                          <Pencil size={15} aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          className="button-quiet button-compact"
                          onClick={() => setStatusStudent(student)}
                        >
                          {student.is_active ? "Nonaktifkan" : "Aktifkan"}
                        </button>
                        <button
                          type="button"
                          className="icon-button danger-icon"
                          aria-label={`Hapus siswa ${student.full_name}`}
                          onClick={() => setDeleteStudentsTarget([student])}
                        >
                          <Trash2 size={15} aria-hidden="true" />
                        </button>
                      </div>
                    </li>
                  );
                })}
              </ul>
              <div className="pagination">
                <span>Menampilkan {rangeStart}-{rangeEnd} dari {data.studentsTotal}</span>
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
      </div>

      <AcademicYearDialog
        open={yearDialogOpen}
        onClose={() => setYearDialogOpen(false)}
        onSaved={(message) => setNotice(message)}
        hasActiveYear={Boolean(activeYear)}
      />
      {activeYear ? (
        <ClassDialog
          open={classDialogOpen}
          onClose={() => setClassDialogOpen(false)}
          onSaved={(message) => setNotice(message)}
          activeYearId={activeYear.id}
          activeYearName={activeYear.name}
          staff={data.staff}
        />
      ) : null}
      <StudentDialog
        open={studentDialogOpen || editStudent !== null}
        onClose={() => {
          setStudentDialogOpen(false);
          setEditStudent(null);
        }}
        onSaved={(message) => setNotice(message)}
        activeYearId={activeYear?.id ?? ""}
        classes={data.classes}
        student={editStudent}
        currentClassId={editStudent ? enrollmentByStudent.get(editStudent.id) ?? null : null}
      />
      <StudentStatusDialog
        student={statusStudent}
        onClose={() => setStatusStudent(null)}
        onSaved={(message) => setNotice(message)}
      />
      <WaliDialog
        open={waliDialogOpen}
        onClose={() => setWaliDialogOpen(false)}
        onCreated={handleWaliCreated}
      />
      <WaliImportDialog
        open={waliImportOpen}
        onClose={() => setWaliImportOpen(false)}
        onImported={(created, failures) => {
          setCredentials(created);
          setCredentialFailures(failures);
          setCredentialsOpen(true);
          setNotice(`${created.length} akun wali kelas dibuat.`);
        }}
      />
      <StudentImportDialog
        open={studentImportOpen}
        onClose={() => setStudentImportOpen(false)}
        activeYearId={activeYear?.id ?? ""}
        classes={data.classes}
        defaultClassId={classFilter || null}
        onImported={(message) => setNotice(message)}
      />
      <CredentialsDialog
        open={credentialsOpen}
        onClose={() => setCredentialsOpen(false)}
        credentials={credentials}
        failures={credentialFailures}
      />
      <DeleteDialog
        open={deleteClassTarget !== null}
        onClose={() => setDeleteClassTarget(null)}
        title="Hapus kelas"
        description={
          deleteClassTarget
            ? `Kelas ${deleteClassTarget.name} hanya dapat dihapus jika belum memiliki siswa, jadwal, atau riwayat kehadiran.`
            : ""
        }
        confirmLabel="Hapus kelas"
        onConfirm={handleDeleteClass}
      />
      <DeleteDialog
        open={deleteWaliTarget !== null}
        onClose={() => setDeleteWaliTarget(null)}
        title="Hapus wali kelas"
        description={
          deleteWaliTarget
            ? `${deleteWaliTarget.full_name} akan dihapus dari daftar aktif dan dilepas dari ${deleteWaliTarget.homeroom_class_count} kelas. Riwayat audit tetap disimpan.`
            : ""
        }
        confirmLabel="Hapus wali kelas"
        onConfirm={handleDeleteWali}
      />
      <DeleteDialog
        open={deleteStudentsTarget !== null}
        onClose={() => setDeleteStudentsTarget(null)}
        title={deleteStudentsTarget && deleteStudentsTarget.length > 1 ? `Hapus ${deleteStudentsTarget.length} siswa` : "Hapus siswa"}
        description={
          deleteStudentsTarget
            ? "Siswa yang sudah memiliki riwayat kehadiran, pengajuan, atau token QR akan dilewati. Gunakan nonaktifkan untuk menyimpan riwayat."
            : ""
        }
        confirmLabel="Hapus siswa"
        onConfirm={handleDeleteStudents}
      />
    </section>
  );
}


