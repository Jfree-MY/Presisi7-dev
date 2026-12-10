import { useEffect, useState } from "react";
import {
  AlertTriangle,
  FileSpreadsheet,
  KeyRound,
  Pencil,
  Power,
  RotateCcw,
  Search,
  ShieldCheck,
  Trash2,
  Upload,
  UserPlus,
  Users,
} from "lucide-react";
import { useDebouncedValue } from "../../lib/use-debounced-value";
import { useQueryClient } from "@tanstack/react-query";
import { invokeEdgeFunction } from "../../lib/functions";
import { mapWithConcurrency } from "../../lib/concurrency";
import { CredentialsDialog, type CredentialRow } from "../master-data/credentials-dialog";
import { AccountDeleteDialog, type DeleteAccountTarget } from "./account-delete-dialog";
import { AccountEditDialog, type EditableAccount } from "./account-edit-dialog";
import { MasterAccountDialog } from "./master-account-dialog";
import { MasterImportDialog } from "./master-import-dialog";
import { StudentAccountDialog } from "./student-account-dialog";
import { StudentImportDialog } from "./student-import-dialog";
import {
  masterRoleLabels,
  useAccountClasses,
  useAccountRole,
  useMasterAccounts,
  useStudentAccounts,
  type MasterRole,
} from "./queries";

type Tab = "master" | "siswa";
type MasterFilter = "all" | MasterRole;
type BulkAction = "reset" | "activate" | "deactivate" | null;

type ResetResult = {
  full_name: string;
  email: string;
  temporary_password: string;
};

type ToggleResult = {
  is_active: boolean;
};

const PAGE_SIZES = [25, 50, 100];

export function AccountsPage() {
  const roleQuery = useAccountRole();
  const queryClient = useQueryClient();
  const isAdmin = roleQuery.data === "admin";
  const [tab, setTab] = useState<Tab>("master");
  const [search, setSearch] = useState("");
  const [classFilter, setClassFilter] = useState("");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(50);
  const [masterFilter, setMasterFilter] = useState<MasterFilter>("all");
  const [masterSearch, setMasterSearch] = useState("");
  const debouncedSearch = useDebouncedValue(search);

  const [masterDialogOpen, setMasterDialogOpen] = useState(false);
  const [masterImportOpen, setMasterImportOpen] = useState(false);
  const [studentDialogOpen, setStudentDialogOpen] = useState(false);
  const [studentImportOpen, setStudentImportOpen] = useState(false);

  const [notice, setNotice] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [failures, setFailures] = useState<Array<{ label: string; reason: string }>>([]);
  const [credentials, setCredentials] = useState<CredentialRow[]>([]);
  const [credentialsOpen, setCredentialsOpen] = useState(false);
  const [bulkAction, setBulkAction] = useState<BulkAction>(null);

  const [selectedMasterIds, setSelectedMasterIds] = useState<Set<string>>(new Set());
  const [selectedStudentIds, setSelectedStudentIds] = useState<Set<string>>(new Set());
  const [deleteTargets, setDeleteTargets] = useState<DeleteAccountTarget[] | null>(null);
  const [editAccount, setEditAccount] = useState<EditableAccount | null>(null);

  const staffQuery = useMasterAccounts(isAdmin);
  const classesQuery = useAccountClasses(isAdmin);
  const studentsQuery = useStudentAccounts(isAdmin, {
    search: debouncedSearch,
    classId: classFilter,
    page,
    pageSize,
  });

  useEffect(() => {
    setPage(1);
    setSelectedStudentIds(new Set());
  }, [debouncedSearch, classFilter, pageSize]);

  useEffect(() => {
    setSelectedMasterIds(new Set());
  }, [masterFilter, masterSearch]);

  const staff = staffQuery.data ?? [];
  const classes = classesQuery.data ?? [];
  const students = studentsQuery.data?.rows ?? [];
  const totalStudents = studentsQuery.data?.total ?? 0;
  const totalPages = Math.max(1, Math.ceil(totalStudents / pageSize));
  const withAccount = students.filter((student) => student.has_account).length;

  const masterTerm = masterSearch.trim().toLowerCase();
  const filteredStaff = staff.filter((person) => {
    const matchesRole = masterFilter === "all" || person.role === masterFilter;
    const matchesSearch =
      masterTerm.length === 0 || person.full_name.toLowerCase().includes(masterTerm);
    return matchesRole && matchesSearch;
  });
  const selectableStudents = students.filter((student) => student.user_id);
  const selectedMaster = staff.filter((person) => selectedMasterIds.has(person.id));
  const selectedStudents = students.filter(
    (student) => student.user_id && selectedStudentIds.has(student.user_id),
  );
  const allMasterSelected =
    filteredStaff.length > 0 && filteredStaff.every((person) => selectedMasterIds.has(person.id));
  const someMasterSelected =
    selectedMasterIds.size > 0 && !allMasterSelected;
  const allStudentsSelected =
    selectableStudents.length > 0 &&
    selectableStudents.every((student) => selectedStudentIds.has(student.user_id ?? ""));
  const someStudentsSelected =
    selectedStudentIds.size > 0 && !allStudentsSelected;

  if (roleQuery.isLoading) {
    return (
      <section className="page-content accounts-page" aria-busy="true">
        <div className="loading-block">Memeriksa akses akun...</div>
      </section>
    );
  }

  if (!isAdmin) {
    return (
      <section className="page-content accounts-page">
        <header className="page-heading">
          <div>
            <p className="eyebrow">AKUN</p>
            <h1>Akun master dan akun siswa</h1>
            <p className="muted">Pembuatan dan pengelolaan akun hanya dilakukan oleh admin.</p>
          </div>
        </header>
        <div className="panel empty-panel">
          <ShieldCheck size={26} aria-hidden="true" />
          <h2>Akses akun dibatasi</h2>
          <p className="muted">
            Hubungi admin sekolah untuk membuat atau mengubah akun master maupun akun siswa.
          </p>
        </div>
      </section>
    );
  }

  const refetchAll = async () => {
    await Promise.all([
      staffQuery.refetch(),
      studentsQuery.refetch(),
      queryClient.invalidateQueries({ queryKey: ["students"] }),
      queryClient.invalidateQueries({ queryKey: ["student-account-status"] }),
    ]);
  };

  const handleMasterCreated = (credential: CredentialRow) => {
    setCredentials([credential]);
    setFailures([]);
    setCredentialsOpen(true);
    setNotice(`Akun master ${credential.full_name} dibuat.`);
  };

  const handleMasterImported = (
    created: CredentialRow[],
    importFailures: Array<{ label: string; reason: string }>,
  ) => {
    setCredentials(created);
    setFailures(importFailures);
    setCredentialsOpen(true);
    setNotice(`${created.length} akun master dibuat.`);
  };

  const handleStudentCreated = (
    message: string,
    studentFailures: Array<{ nis: string; reason: string }>,
  ) => {
    setActionError(null);
    setFailures(studentFailures.map((row) => ({ label: row.nis, reason: row.reason })));
    setNotice(message);
  };

  const toggleMasterSelection = (id: string) => {
    setSelectedMasterIds((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleStudentSelection = (userId: string) => {
    setSelectedStudentIds((current) => {
      const next = new Set(current);
      if (next.has(userId)) next.delete(userId);
      else next.add(userId);
      return next;
    });
  };

  const toggleAllMaster = () => {
    setSelectedMasterIds((current) => {
      const next = new Set(current);
      if (allMasterSelected) {
        for (const person of filteredStaff) next.delete(person.id);
      } else {
        for (const person of filteredStaff) next.add(person.id);
      }
      return next;
    });
  };

  const toggleAllStudents = () => {
    setSelectedStudentIds((current) => {
      const next = new Set(current);
      if (allStudentsSelected) {
        for (const student of selectableStudents) {
          if (student.user_id) next.delete(student.user_id);
        }
      } else {
        for (const student of selectableStudents) {
          if (student.user_id) next.add(student.user_id);
        }
      }
      return next;
    });
  };

  const bulkReset = async (targets: Array<{ user_id: string; full_name: string }>) => {
    if (targets.length === 0) return;
    setBulkAction("reset");
    setActionError(null);
    const results = await mapWithConcurrency(targets, 4, async (target) => {
      try {
        const result = await invokeEdgeFunction<ResetResult>("admin-account-actions", {
          action: "reset_password",
          user_id: target.user_id,
        });
        return {
          credential: {
            full_name: result.full_name || target.full_name,
            email: result.email || "-",
            password: result.temporary_password,
          } as CredentialRow,
          failure: null,
        };
      } catch (error) {
        return {
          credential: null,
          failure: {
            label: target.full_name,
            reason: error instanceof Error ? error.message : "Reset password gagal.",
          },
        };
      }
    });

    const created = results.flatMap((item) => item.credential ? [item.credential] : []);
    const failed = results.flatMap((item) => item.failure ? [item.failure] : []);
    setBulkAction(null);
    setSelectedMasterIds(new Set());
    setSelectedStudentIds(new Set());
    await refetchAll();

    if (created.length > 0) {
      setCredentials(created);
      setFailures(failed);
      setCredentialsOpen(true);
      setNotice(`${created.length} password akun direset.`);
    } else {
      setActionError(failed[0]?.reason ?? "Reset password gagal.");
    }
  };

  const bulkToggle = async (
    targets: Array<{ user_id: string; full_name: string }>,
    isActive: boolean,
  ) => {
    if (targets.length === 0) return;
    setBulkAction(isActive ? "activate" : "deactivate");
    setActionError(null);
    const results = await mapWithConcurrency(targets, 4, async (target) => {
      try {
        await invokeEdgeFunction<ToggleResult>("admin-account-actions", {
          action: "set_active",
          user_id: target.user_id,
          is_active: isActive,
        });
        return null;
      } catch (error) {
        return error instanceof Error ? error.message : "Aksi akun gagal.";
      }
    });

    const failed = results.filter((item): item is string => Boolean(item));
    setBulkAction(null);
    setSelectedMasterIds(new Set());
    setSelectedStudentIds(new Set());
    await refetchAll();

    if (failed.length > 0) {
      setActionError(`${targets.length - failed.length} akun diproses. ${failed.length} gagal: ${failed[0]}`);
    } else {
      setNotice(
        `${targets.length} akun ${isActive ? "diaktifkan" : "dinonaktifkan"}.`,
      );
    }
  };

  const handleDeleted = (message: string, failed: Array<{ user_id: string; reason: string }>) => {
    setNotice(message);
    setFailures(failed.map((row) => ({ label: row.user_id, reason: row.reason })));
    setSelectedMasterIds(new Set());
    setSelectedStudentIds(new Set());
    void refetchAll();
  };

  const handleAccountSaved = (message: string) => {
    setNotice(message);
    setEditAccount(null);
    void refetchAll();
  };

  const masterTargets = selectedMaster.map((person) => ({
    user_id: person.id,
    full_name: person.full_name,
  }));
  const studentTargets = selectedStudents.map((student) => ({
    user_id: student.user_id ?? "",
    full_name: student.full_name,
  }));

  return (
    <section className="page-content accounts-page">
      <header className="page-heading">
        <div>
          <p className="eyebrow">AKUN</p>
          <h1>Akun master dan akun siswa</h1>
          <p className="muted">
            Akun master memakai email dan password. Akun siswa memakai NIS dan password.
          </p>
        </div>
      </header>

      {notice ? <p className="alert-success" role="status">{notice}</p> : null}
      {actionError ? <p className="alert-error" role="alert">{actionError}</p> : null}

      <div className="account-summary">
        <article>
          <span>Akun master</span>
          <strong>{staff.length}</strong>
          <small>admin, staff TU, dan guru</small>
        </article>
        <article>
          <span>Akun siswa</span>
          <strong>{withAccount}</strong>
          <small>dari {totalStudents} siswa pada daftar ini</small>
        </article>
      </div>

      <div className="report-tabbar" role="tablist" aria-label="Jenis akun">
        <button
          type="button"
          role="tab"
          aria-selected={tab === "master"}
          className={tab === "master" ? "report-tab active" : "report-tab"}
          onClick={() => setTab("master")}
        >
          <KeyRound size={15} aria-hidden="true" /> Akun master
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === "siswa"}
          className={tab === "siswa" ? "report-tab active" : "report-tab"}
          onClick={() => setTab("siswa")}
        >
          <Users size={15} aria-hidden="true" /> Akun siswa
        </button>
      </div>

      {tab === "master" ? (
        <section className="panel" aria-labelledby="master-accounts-title">
          <div className="panel-head">
            <div>
              <h2 id="master-accounts-title">Akun master</h2>
              <p className="muted">
                {filteredStaff.length} akun pada filter ini. Pilih akun untuk reset password, aktif/nonaktif, atau hapus.
              </p>
            </div>
            <div className="panel-actions">
              <button type="button" className="button-quiet button-compact" onClick={() => setMasterImportOpen(true)}>
                <Upload size={15} aria-hidden="true" /> Impor .xlsx
              </button>
              <button type="button" className="button-outline button-compact" onClick={() => setMasterDialogOpen(true)}>
                <UserPlus size={15} aria-hidden="true" /> Akun master
              </button>
            </div>
          </div>

          <div className="student-toolbar account-toolbar account-toolbar-master">
            <div className="form-field">
              <label className="field-label" htmlFor="master-search">Cari nama akun</label>
              <div className="search-input account-search">
                <Search size={16} aria-hidden="true" />
                <input
                  id="master-search"
                  type="search"
                  placeholder="Cari nama lengkap akun"
                  value={masterSearch}
                  onChange={(event) => setMasterSearch(event.target.value)}
                />
              </div>
            </div>
            <div className="form-field">
              <label className="field-label" htmlFor="master-filter">Tipe akun</label>
              <select
                id="master-filter"
                value={masterFilter}
                onChange={(event) => setMasterFilter(event.target.value as MasterFilter)}
              >
                <option value="all">Semua akun master</option>
                <option value="admin">Admin</option>
                <option value="petugas_tu">Staff TU</option>
                <option value="wali_kelas">Guru / Wali Kelas</option>
              </select>
            </div>
          </div>

          {selectedMasterIds.size > 0 ? (
            <div className="bulk-bar account-bulk-bar">
              <span>{selectedMasterIds.size} akun master dipilih</span>
              <div className="panel-actions">
                <button type="button" className="button-outline button-compact" onClick={() => void bulkReset(masterTargets)} disabled={bulkAction !== null}>
                  <RotateCcw size={14} aria-hidden="true" /> Reset password
                </button>
                <button type="button" className="button-quiet button-compact" onClick={() => void bulkToggle(masterTargets, false)} disabled={bulkAction !== null}>
                  <Power size={14} aria-hidden="true" /> Nonaktifkan
                </button>
                <button type="button" className="button-quiet button-compact" onClick={() => void bulkToggle(masterTargets, true)} disabled={bulkAction !== null}>
                  <Power size={14} aria-hidden="true" /> Aktifkan
                </button>
                <button
                  type="button"
                  className="button-danger button-compact"
                  disabled={bulkAction !== null}
                  onClick={() =>
                    setDeleteTargets(
                      selectedMaster.map((person) => ({
                        user_id: person.id,
                        full_name: person.full_name,
                        role: masterRoleLabels[person.role] ?? person.role,
                      })),
                    )
                  }
                >
                  <Trash2 size={14} aria-hidden="true" /> Hapus terpilih
                </button>
              </div>
            </div>
          ) : null}

          {staffQuery.isLoading ? (
            <p className="loading-block">Memuat akun master...</p>
          ) : staffQuery.isError ? (
            <div className="inline-error" role="alert">
              <p>Akun master gagal dimuat.</p>
              <button type="button" className="button-quiet" onClick={() => void staffQuery.refetch()}>
                Coba lagi
              </button>
            </div>
          ) : filteredStaff.length === 0 ? (
            <div className="empty-panel empty-panel-compact">
              <UserPlus size={24} aria-hidden="true" />
              <h3>Tidak ada akun master pada filter ini</h3>
              <p className="muted">Ubah filter tipe akun atau tambahkan akun master baru.</p>
            </div>
          ) : (
            <>
              <label className="form-check select-all">
                <input
                  type="checkbox"
                  checked={allMasterSelected}
                  ref={(element) => {
                    if (element) element.indeterminate = someMasterSelected;
                  }}
                  onChange={toggleAllMaster}
                />
                <span>Pilih semua akun pada filter ini</span>
              </label>
              <div className="table-scroll">
                <table className="account-table master-account-table">
                  <thead>
                    <tr>
                      <th scope="col">
                        <input
                          type="checkbox"
                          className="row-check"
                          checked={allMasterSelected}
                          ref={(element) => {
                            if (element) element.indeterminate = someMasterSelected;
                          }}
                          onChange={toggleAllMaster}
                          aria-label="Pilih semua akun master pada filter ini"
                        />
                      </th>
                      <th scope="col">Nama lengkap</th>
                      <th scope="col">Email</th>
                      <th scope="col">Role</th>
                      <th scope="col">Status</th>
                      <th scope="col">Ubah</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredStaff.map((person) => (
                      <tr key={person.id}>
                        <td>
                          <input
                            type="checkbox"
                            className="row-check"
                            checked={selectedMasterIds.has(person.id)}
                            onChange={() => toggleMasterSelection(person.id)}
                            aria-label={`Pilih akun ${person.full_name}`}
                          />
                        </td>
                        <th scope="row">
                          <span className="report-student">{person.full_name}</span>
                          {person.role === "wali_kelas" ? (
                            <span className="report-nis">{person.homeroom_class_count} kelas binaan</span>
                          ) : null}
                        </th>
                        <td className="account-email">{person.email ?? "Email tidak tersedia"}</td>
                        <td>
                          <span className={`account-role account-role-${person.role}`}>
                            {masterRoleLabels[person.role] ?? person.role}
                          </span>
                        </td>
                        <td>
                          <span className={person.is_active ? "status-pill status-active" : "status-pill status-inactive"}>
                            {person.is_active ? "Aktif" : "Nonaktif"}
                          </span>
                        </td>
                        <td>
                          <button
                            type="button"
                            className="icon-button"
                            aria-label={`Ubah akun ${person.full_name}`}
                            onClick={() =>
                              setEditAccount({
                                user_id: person.id,
                                kind: "master",
                                full_name: person.full_name,
                                email: person.email,
                              })
                            }
                          >
                            <Pencil size={15} aria-hidden="true" />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </section>
      ) : (
        <section className="panel" aria-labelledby="student-accounts-title">
          <div className="panel-head">
            <div>
              <h2 id="student-accounts-title">Akun siswa</h2>
              <p className="muted">
                Impor NIS, nama, dan password. Pilih akun untuk reset password, aktif/nonaktif, atau hapus.
              </p>
            </div>
            <div className="panel-actions">
              <button type="button" className="button-quiet button-compact" onClick={() => setStudentImportOpen(true)}>
                <FileSpreadsheet size={15} aria-hidden="true" /> Impor .xlsx
              </button>
              <button type="button" className="button-outline button-compact" onClick={() => setStudentDialogOpen(true)}>
                <UserPlus size={15} aria-hidden="true" /> Akun siswa
              </button>
            </div>
          </div>

          <div className="student-toolbar account-toolbar">
            <div className="form-field">
              <label className="field-label" htmlFor="account-search">Cari NIS atau nama</label>
              <div className="search-input account-search">
                <Search size={16} aria-hidden="true" />
                <input
                  id="account-search"
                  type="search"
                  placeholder="Nama atau NIS siswa"
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                />
              </div>
            </div>
            <div className="form-field">
              <label className="field-label" htmlFor="account-class">Kelas</label>
              <select
                id="account-class"
                value={classFilter}
                onChange={(event) => setClassFilter(event.target.value)}
              >
                <option value="">Semua kelas</option>
                {classes.map((item) => (
                  <option key={item.id} value={item.id}>{item.name}</option>
                ))}
              </select>
            </div>
            <div className="form-field">
              <label className="field-label" htmlFor="account-page-size">Data tampil</label>
              <select
                id="account-page-size"
                value={pageSize}
                onChange={(event) => setPageSize(Number(event.target.value))}
              >
                {PAGE_SIZES.map((size) => (
                  <option key={size} value={size}>{size}</option>
                ))}
              </select>
            </div>
          </div>

          {selectedStudentIds.size > 0 ? (
            <div className="bulk-bar account-bulk-bar">
              <span>{selectedStudentIds.size} akun siswa dipilih</span>
              <div className="panel-actions">
                <button type="button" className="button-outline button-compact" onClick={() => void bulkReset(studentTargets)} disabled={bulkAction !== null}>
                  <RotateCcw size={14} aria-hidden="true" /> Reset password
                </button>
                <button type="button" className="button-quiet button-compact" onClick={() => void bulkToggle(studentTargets, false)} disabled={bulkAction !== null}>
                  <Power size={14} aria-hidden="true" /> Nonaktifkan
                </button>
                <button type="button" className="button-quiet button-compact" onClick={() => void bulkToggle(studentTargets, true)} disabled={bulkAction !== null}>
                  <Power size={14} aria-hidden="true" /> Aktifkan
                </button>
                <button
                  type="button"
                  className="button-danger button-compact"
                  disabled={bulkAction !== null}
                  onClick={() =>
                    setDeleteTargets(
                      selectedStudents.map((student) => ({
                        user_id: student.user_id ?? "",
                        full_name: student.full_name,
                        role: "Siswa",
                      })),
                    )
                  }
                >
                  <Trash2 size={14} aria-hidden="true" /> Hapus terpilih
                </button>
              </div>
            </div>
          ) : null}

          {studentsQuery.isLoading ? (
            <p className="loading-block">Memuat akun siswa...</p>
          ) : studentsQuery.isError ? (
            <div className="inline-error" role="alert">
              <p>Akun siswa gagal dimuat.</p>
              <button type="button" className="button-quiet" onClick={() => void studentsQuery.refetch()}>
                Coba lagi
              </button>
            </div>
          ) : students.length === 0 ? (
            <div className="empty-panel empty-panel-compact">
              <Users size={24} aria-hidden="true" />
              <h3>{debouncedSearch || classFilter ? "Tidak ada siswa yang cocok" : "Belum ada akun siswa"}</h3>
              <p className="muted">
                {debouncedSearch || classFilter
                  ? "Coba kata kunci atau kelas lain."
                  : "Impor akun siswa dari file .xlsx atau tambahkan satu per satu."}
              </p>
            </div>
          ) : (
            <>
              <div className="table-scroll">
                <table className="account-table">
                  <thead>
                    <tr>
                      <th scope="col">
                        <input
                          type="checkbox"
                          className="row-check"
                          checked={allStudentsSelected}
                          ref={(element) => {
                            if (element) element.indeterminate = someStudentsSelected;
                          }}
                          onChange={toggleAllStudents}
                          aria-label="Pilih semua akun siswa pada halaman ini"
                        />
                      </th>
                      <th scope="col">NIS</th>
                      <th scope="col">Nama</th>
                      <th scope="col">Kelas</th>
                      <th scope="col">Akun login</th>
                      <th scope="col">Ubah</th>
                    </tr>
                  </thead>
                  <tbody>
                    {students.map((student) => (
                      <tr key={student.id}>
                        <td>
                          <input
                            type="checkbox"
                            className="row-check"
                            checked={Boolean(student.user_id && selectedStudentIds.has(student.user_id))}
                            onChange={() => {
                              if (student.user_id) toggleStudentSelection(student.user_id);
                            }}
                            disabled={!student.user_id}
                            aria-label={`Pilih akun ${student.full_name}`}
                          />
                        </td>
                        <td>{student.nis}</td>
                        <th scope="row">{student.full_name}</th>
                        <td>{student.class_name ?? "Belum ditetapkan"}</td>
                        <td>
                          <span className={student.has_account ? (student.account_active ? "status-pill status-active" : "status-pill status-inactive") : "status-pill status-inactive"}>
                            {student.has_account
                              ? student.account_active
                                ? "Aktif"
                                : "Nonaktif"
                              : "Belum dibuat"}
                          </span>
                        </td>
                        <td>
                          {student.user_id ? (
                            <button
                              type="button"
                              className="icon-button"
                              aria-label={`Ubah akun ${student.full_name}`}
                              onClick={() =>
                                setEditAccount({
                                  user_id: student.user_id ?? "",
                                  kind: "siswa",
                                  full_name: student.full_name,
                                  nis: student.nis,
                                })
                              }
                            >
                              <Pencil size={15} aria-hidden="true" />
                            </button>
                          ) : (
                            <span className="field-hint">-</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="pagination">
                <span>Menampilkan {students.length} dari {totalStudents} siswa. Halaman {page} dari {totalPages}</span>
                <div className="pagination-actions">
                  <button
                    type="button"
                    className="button-quiet button-compact"
                    onClick={() => setPage((current) => Math.max(1, current - 1))}
                    disabled={page <= 1}
                  >
                    Sebelumnya
                  </button>
                  <button
                    type="button"
                    className="button-quiet button-compact"
                    onClick={() => setPage((current) => Math.min(totalPages, current + 1))}
                    disabled={page >= totalPages}
                  >
                    Berikutnya
                  </button>
                </div>
              </div>
            </>
          )}
        </section>
      )}

      {failures.length > 0 ? (
        <div className="import-failures" role="status">
          <strong>Baris yang gagal</strong>
          <ul>
            {failures.slice(0, 10).map((row) => (
              <li key={`${row.label}-${row.reason}`}>
                <span>{row.label}</span>
                <span>{row.reason}</span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      <MasterAccountDialog
        open={masterDialogOpen}
        onClose={() => setMasterDialogOpen(false)}
        onCreated={handleMasterCreated}
      />
      <MasterImportDialog
        open={masterImportOpen}
        onClose={() => setMasterImportOpen(false)}
        onImported={handleMasterImported}
      />
      <StudentAccountDialog
        open={studentDialogOpen}
        onClose={() => setStudentDialogOpen(false)}
        onCreated={handleStudentCreated}
      />
      <StudentImportDialog
        open={studentImportOpen}
        onClose={() => setStudentImportOpen(false)}
        onImported={handleStudentCreated}
      />
      <AccountEditDialog
        open={editAccount !== null}
        account={editAccount}
        onClose={() => setEditAccount(null)}
        onSaved={handleAccountSaved}
      />
      <AccountDeleteDialog
        open={deleteTargets !== null}
        accounts={deleteTargets ?? []}
        onClose={() => setDeleteTargets(null)}
        onDeleted={handleDeleted}
      />
      <CredentialsDialog
        open={credentialsOpen}
        onClose={() => setCredentialsOpen(false)}
        credentials={credentials}
        failures={failures}
      />
      {roleQuery.isError ? (
        <p className="alert-error" role="alert">
          <AlertTriangle size={16} aria-hidden="true" /> Role akun gagal diperiksa.
        </p>
      ) : null}
    </section>
  );
}
