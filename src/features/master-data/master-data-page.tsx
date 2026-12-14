import { newUuid } from "../../lib/uuid";
import { Link } from "react-router-dom";
import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  CalendarDays,
  CalendarPlus,
  GraduationCap,
  LockKeyhole,
  Pencil,
  Plus,
  RefreshCw,
  Trash2,
  Upload,
  Users,
} from "lucide-react";
import { getSupabase } from "../../lib/supabase";
import { unwrapRpc } from "../../lib/rpc";
import { useMasterData, type ClassRow } from "./queries";
import { AcademicYearDialog } from "./academic-year-dialog";
import { AcademicYearWizard } from "./academic-year-wizard";
import { ClassDialog } from "./class-dialog";
import { ClassGroupImportDialog } from "./class-group-import-dialog";
import { ClassMembersDialog } from "./class-members-dialog";
import { ClassEditDialog } from "./class-edit-dialog";
import { ClassDeleteDialog } from "./class-delete-dialog";

const dateFormatter = new Intl.DateTimeFormat("id-ID", {
  day: "numeric",
  month: "long",
  year: "numeric",
  timeZone: "UTC",
});

function formatDate(value: string): string {
  return dateFormatter.format(new Date(`${value}T00:00:00Z`));
}

type MasterDataView = "years" | "classes";

export function MasterDataPage({ view }: { view: MasterDataView }) {
  const isYears = view === "years";
  const [yearDialogOpen, setYearDialogOpen] = useState(false);
  const [wizardOpen, setWizardOpen] = useState(false);
  const [classDialogOpen, setClassDialogOpen] = useState(false);
  const [groupImportOpen, setGroupImportOpen] = useState(false);
  const [groupImportClassId, setGroupImportClassId] = useState<string | null>(null);
  const [editClass, setEditClass] = useState<ClassRow | null>(null);
  const [membersClass, setMembersClass] = useState<{ id: string; name: string } | null>(null);
  const [deleteClassTarget, setDeleteClassTarget] = useState<{ id: string; name: string } | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const queryClient = useQueryClient();

  const data = useMasterData({
    search: "",
    classId: null,
    page: 1,
    pageSize: 30,
  });

  const activeYear = data.activeYear;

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
      queryClient.invalidateQueries({ queryKey: ["class-members"] }),
    ]);
    setNotice(`Kelas ${deleteClassTarget.name} dihapus.`);
    setDeleteClassTarget(null);
  };

  const handleGroupImported = async (message: string) => {
    setActionError(null);
    setNotice(message);
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["students"] }),
      queryClient.invalidateQueries({ queryKey: ["enrollments"] }),
      queryClient.invalidateQueries({ queryKey: ["classes"] }),
      queryClient.invalidateQueries({ queryKey: ["class-members"] }),
    ]);
  };

  const handleMembersChanged = async (message: string) => {
    setActionError(null);
    setNotice(message);
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["students"] }),
      queryClient.invalidateQueries({ queryKey: ["enrollments"] }),
      queryClient.invalidateQueries({ queryKey: ["classes"] }),
      queryClient.invalidateQueries({ queryKey: ["class-members"] }),
    ]);
  };

  const handleClassUpdated = async (message: string) => {
    setActionError(null);
    setNotice(message);
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["classes"] }),
      queryClient.invalidateQueries({ queryKey: ["enrollments"] }),
    ]);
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
            <p className="eyebrow">{isYears ? "TAHUN AJARAN" : "KELAS"}</p>
            <h1>{isYears ? "Tahun ajaran" : "Kelas dan siswa"}</h1>
            <p className="muted">Halaman ini membutuhkan akses Admin atau Staff TU.</p>
          </div>
        </header>
        <div className="panel empty-panel">
          <LockKeyhole size={26} aria-hidden="true" />
          <h2>Akses halaman dibatasi</h2>
          <p className="muted">
            Hubungi Admin sekolah bila Anda memerlukan akses pengelolaan tahun ajaran atau kelas.
          </p>
        </div>
      </section>
    );
  }

  return (
    <section className="page-content master-page">
      <header className="page-heading">
        <div>
          <p className="eyebrow">{isYears ? "TAHUN AJARAN" : "KELAS"}</p>
          <h1>{isYears ? "Tahun ajaran" : "Kelas dan siswa"}</h1>
          <p className="muted">
            {isYears
              ? "Buat dan aktifkan periode tahun ajaran sebelum menyusun kelas."
              : activeYear
                ? `Tahun ajaran aktif: ${activeYear.name}. Tambah kelas, impor grup, lalu lihat anggotanya.`
                : "Aktifkan tahun ajaran terlebih dahulu sebelum membuat kelas."}
          </p>
        </div>
        {isYears ? (
          <div className="panel-actions">
            {data.role === "admin" ? (
              <button type="button" className="button-quiet" onClick={() => setWizardOpen(true)}>
                <CalendarPlus size={16} aria-hidden="true" /> Siapkan tahun baru
              </button>
            ) : null}
            <button type="button" className="button-outline" onClick={() => setYearDialogOpen(true)}>
              <Plus size={16} aria-hidden="true" /> Tambah tahun ajaran
            </button>
          </div>
        ) : null}
      </header>

      {notice ? <p className="alert-success" role="status">{notice}</p> : null}
      {actionError ? <p className="alert-error" role="alert">{actionError}</p> : null}

      {isYears ? (
        <>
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
                Buat tahun ajaran dan aktifkan agar kelas serta siswa dapat disusun.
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
        </>
      ) : (
        <>
          {!activeYear ? (
            <div className="panel empty-panel">
              <CalendarDays size={26} aria-hidden="true" />
              <h2>Belum ada tahun ajaran aktif</h2>
              <p className="muted">Aktifkan tahun ajaran terlebih dahulu agar kelas dapat dibuat.</p>
              <Link className="button-outline" to="/tahun-ajaran">Buka halaman tahun ajaran</Link>
            </div>
          ) : (
            <section className="panel" aria-labelledby="classes-title">
              <div className="panel-head">
                <div>
                  <h2 id="classes-title">Kelas</h2>
                  <p className="muted">
                    {data.classes.length} kelas pada tahun ajaran aktif. Tambah kelas atau impor anggota grup berdasarkan NIS.
                  </p>
                </div>
                <div className="panel-actions">
                  <button type="button" className="button-quiet button-compact" onClick={() => setGroupImportOpen(true)}>
                    <Upload size={15} aria-hidden="true" /> Impor grup
                  </button>
                  <button type="button" className="button-outline button-compact" onClick={() => setClassDialogOpen(true)}>
                    <Plus size={15} aria-hidden="true" /> Kelas
                  </button>
                </div>
              </div>

              {data.classesLoading ? (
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
                            ? `Wali: ${data.staff.find((person) => person.id === item.homeroom_teacher_id)?.full_name ?? "tidak ditemukan"}`
                            : "Wali kelas belum ditentukan"}
                        </span>
                      </div>
                      <div className="class-actions">
                        <span className="count-pill">{data.classStudentCounts.get(item.id) ?? 0} siswa</span>
                        <button
                          type="button"
                          className="button-quiet button-compact"
                          onClick={() => setMembersClass({ id: item.id, name: item.name })}
                        >
                          <Users size={14} aria-hidden="true" /> Anggota
                        </button>
                        <button
                          type="button"
                          className="icon-button"
                          aria-label={`Ubah kelas ${item.name}`}
                          onClick={() => setEditClass(item)}
                        >
                          <Pencil size={15} aria-hidden="true" />
                        </button>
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
          )}
        </>
      )}

      <AcademicYearWizard
        open={wizardOpen}
        onClose={() => setWizardOpen(false)}
        onSaved={(message) => {
          setNotice(message);
          setActionError(null);
        }}
      />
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
          classes={data.classes}
        />
      ) : null}
      {activeYear ? (
        <ClassGroupImportDialog
          open={groupImportOpen}
          onClose={() => {
            setGroupImportOpen(false);
            setGroupImportClassId(null);
          }}
          classes={data.classes}
          activeYearId={activeYear.id}
          defaultClassId={groupImportClassId ?? undefined}
          onImported={(message) => void handleGroupImported(message)}
        />
      ) : null}
      {activeYear ? (
        <ClassMembersDialog
          open={membersClass !== null}
          onClose={() => setMembersClass(null)}
          classId={membersClass?.id ?? null}
          className={membersClass?.name ?? ""}
          academicYearId={activeYear.id}
          onAddMembers={() => {
            if (!membersClass) return;
            setGroupImportClassId(membersClass.id);
            setMembersClass(null);
            setGroupImportOpen(true);
          }}
          onMembersChanged={(message) => void handleMembersChanged(message)}
        />
      ) : null}
      <ClassEditDialog
        open={editClass !== null}
        classRow={editClass}
        staff={data.staff}
        classes={data.classes}
        onClose={() => setEditClass(null)}
        onSaved={(message) => void handleClassUpdated(message)}
      />
      <ClassDeleteDialog
        open={deleteClassTarget !== null}
        onClose={() => setDeleteClassTarget(null)}
        target={deleteClassTarget}
        onConfirm={handleDeleteClass}
      />
    </section>
  );
}

export function AcademicYearPage() {
  return <MasterDataPage view="years" />;
}

export function ClassesPage() {
  return <MasterDataPage view="classes" />;
}
