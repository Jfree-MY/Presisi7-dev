import { useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CalendarPlus, GraduationCap, Layers, ListChecks } from "lucide-react";
import { Modal } from "../../components/ui/modal";
import { getSupabase } from "../../lib/supabase";
import { unwrapRpc } from "../../lib/rpc";
import { newUuid } from "../../lib/uuid";
import type { AcademicYear } from "./queries";

type Mode = "continue" | "promote" | "empty";

type PreviewClass = {
  source_class_id: string;
  name: string;
  grade_level: number;
  homeroom_teacher_id: string | null;
  homeroom_teacher_name: string;
  student_count: number;
  suggested_name: string;
  suggested_grade: number;
  suggested_action: "copy" | "graduate";
};

type PreviewData = {
  source_year: AcademicYear;
  mode: Mode;
  classes: PreviewClass[];
};

type PrepareResult = {
  id: string;
  name: string;
  is_active: boolean;
  classes_copied: number;
  students_enrolled: number;
  students_graduated: number;
  enrollments_closed: number;
};

type Props = {
  open: boolean;
  onClose: () => void;
  onSaved: (message: string) => void;
};

function addDays(value: string, days: number): string {
  const date = new Date(`${value}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

function suggestYearName(source: AcademicYear | null): string {
  if (!source) return "";
  if (/ganjil/i.test(source.name)) return source.name.replace(/ganjil/i, "Genap");
  return `${source.name} berikutnya`;
}

function suggestNextYearName(source: AcademicYear | null): string {
  if (!source) return "";
  const match = source.name.match(/(\d{4})\s*\/\s*(\d{4})/);
  if (!match) return `${source.name} berikutnya`;
  return `${Number(match[1]) + 1}/${Number(match[2]) + 1}`;
}

const modeMeta: { value: Mode; label: string; hint: string; icon: typeof Layers }[] = [
  {
    value: "continue",
    label: "Lanjutkan kelas",
    hint: "Kelas dan tingkat tetap, siswa dipindahkan ke periode berikutnya.",
    icon: Layers,
  },
  {
    value: "promote",
    label: "Naik kelas",
    hint: "Tingkat kelas naik satu. Kelas tingkat 12 ditandai lulus dan tidak didaftarkan.",
    icon: GraduationCap,
  },
  {
    value: "empty",
    label: "Hanya tahun ajaran",
    hint: "Buat periode kosong, kelas dan siswa diisi manual.",
    icon: CalendarPlus,
  },
];

export function AcademicYearWizard({ open, onClose, onSaved }: Props) {
  const queryClient = useQueryClient();
  const [sourceYearId, setSourceYearId] = useState("");
  const [targetChoice, setTargetChoice] = useState("new");
  const [mode, setMode] = useState<Mode>("continue");
  const [name, setName] = useState("");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [activate, setActivate] = useState(false);
  const [serverError, setServerError] = useState<string | null>(null);
  const initializedRef = useRef(false);

  const yearsQuery = useQuery({
    queryKey: ["academic-years"],
    enabled: open,
    queryFn: async (): Promise<AcademicYear[]> => {
      const { data, error } = await getSupabase()
        .from("academic_years")
        .select("id,name,start_date,end_date,is_active")
        .order("start_date", { ascending: false });
      if (error) throw error;
      return (data ?? []) as AcademicYear[];
    },
  });

  const years = useMemo(() => yearsQuery.data ?? [], [yearsQuery.data]);
  const activeYear = years.find((year) => year.is_active) ?? null;
  const sourceYear = years.find((year) => year.id === sourceYearId) ?? null;
  const targetYear = targetChoice === "new" ? null : years.find((year) => year.id === targetChoice) ?? null;
  const effectiveMode: Mode = targetYear ? (mode === "empty" ? "continue" : mode) : mode;

  useEffect(() => {
    if (!open) {
      initializedRef.current = false;
      return;
    }
    if (initializedRef.current || years.length === 0) return;
    initializedRef.current = true;
    const source = activeYear ?? years[0] ?? null;
    const suggestion = source ? suggestYearName(source) : "";
    const existing = source
      ? years.find(
          (year) =>
            year.id !== source.id &&
            year.name.trim().toLowerCase() === suggestion.toLowerCase(),
        )
      : null;
    setSourceYearId(source?.id ?? "");
    setTargetChoice(existing?.id ?? "new");
    setMode("continue");
    setServerError(null);
    setActivate(false);
    setName(suggestion);
    setStartDate(source ? addDays(source.end_date, 1) : "");
    setEndDate(source ? addDays(source.end_date, 181) : "");
  }, [open, years, activeYear]);

  useEffect(() => {
    if (!open || targetYear) return;
    if (mode === "promote" && sourceYear) {
      setName(suggestNextYearName(sourceYear));
      setStartDate(addDays(sourceYear.end_date, 1));
      setEndDate(addDays(sourceYear.end_date, 365));
    } else if (sourceYear) {
      setName(suggestYearName(sourceYear));
      setStartDate(addDays(sourceYear.end_date, 1));
      setEndDate(addDays(sourceYear.end_date, 181));
    }
  }, [mode, targetYear, open, sourceYear]);

  const previewQuery = useQuery({
    queryKey: ["academic-year-preview", sourceYearId, effectiveMode],
    enabled: open && Boolean(sourceYearId) && effectiveMode !== "empty",
    queryFn: async (): Promise<PreviewData> => {
      const { data, error } = await getSupabase().rpc("rpc_academic_year_transition_preview", {
        p_source_year_id: sourceYearId,
        p_mode: effectiveMode,
      });
      if (error) throw error;
      return unwrapRpc<PreviewData>(data);
    },
  });

  const preview = previewQuery.data;
  const targetOptions = years.filter((year) => year.id !== sourceYearId);

  const mutation = useMutation({
    mutationFn: async () => {
      if (!targetYear && (name.trim().length < 4 || !startDate || !endDate)) {
        throw new Error("Lengkapi nama dan tanggal tahun ajaran.");
      }
      if (startDate && endDate && endDate <= startDate) {
        throw new Error("Tanggal selesai harus setelah tanggal mulai.");
      }
      if (effectiveMode !== "empty" && !sourceYearId) {
        throw new Error("Pilih tahun ajaran sumber.");
      }
      if (effectiveMode !== "empty" && preview && preview.classes.length === 0) {
        throw new Error("Tahun sumber belum memiliki kelas untuk dipindahkan.");
      }

      const classMap =
        effectiveMode === "empty"
          ? null
          : (preview?.classes ?? []).map((row) => ({
              source_class_id: row.source_class_id,
              target_name: row.suggested_name,
              target_grade: row.suggested_grade,
              homeroom_teacher_id: row.homeroom_teacher_id,
              action: row.suggested_action,
            }));

      const { data, error } = await getSupabase().rpc("rpc_prepare_academic_year", {
        p_name: targetYear?.name ?? name.trim(),
        p_start_date: targetYear?.start_date ?? startDate,
        p_end_date: targetYear?.end_date ?? endDate,
        ...(effectiveMode !== "empty" && sourceYearId ? { p_source_year_id: sourceYearId } : {}),
        p_mode: effectiveMode,
        p_activate: activate,
        p_class_map: classMap as never,
        ...(targetYear ? { p_target_year_id: targetYear.id } : {}),
        p_idempotency_key: newUuid(),
      });
      if (error) throw error;
      return unwrapRpc<PrepareResult>(data);
    },
    onSuccess: async (result) => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["academic-years"] }),
        queryClient.invalidateQueries({ queryKey: ["classes"] }),
        queryClient.invalidateQueries({ queryKey: ["enrollments"] }),
        queryClient.invalidateQueries({ queryKey: ["students"] }),
      ]);
      onSaved(
        `${result.name} siap: ${result.classes_copied} kelas, ${result.students_enrolled} siswa didaftarkan` +
          (result.students_graduated > 0 ? `, ${result.students_graduated} siswa lulus` : "") +
          (result.is_active ? ", dan tahun ajaran diaktifkan" : "") +
          ".",
      );
      onClose();
    },
    onError: (error) => {
      setServerError(error instanceof Error ? error.message : "Tahun ajaran gagal disiapkan.");
    },
  });

  const isBusy = mutation.isPending;
  const canSubmit =
    !isBusy &&
    Boolean(sourceYearId || effectiveMode === "empty") &&
    (effectiveMode === "empty" || previewQuery.isSuccess);

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Siapkan tahun ajaran baru"
      description="Buat periode baru dan pindahkan kelas serta siswa dalam satu langkah."
    >
      <form
        className="form-grid year-wizard"
        onSubmit={(event) => {
          event.preventDefault();
          setServerError(null);
          mutation.mutate();
        }}
      >
        <div className="form-field form-field-full">
          <label className="field-label" htmlFor="wizard-source">Tahun ajaran sumber</label>
          <select
            id="wizard-source"
            value={sourceYearId}
            onChange={(event) => setSourceYearId(event.target.value)}
            disabled={isBusy || yearsQuery.isLoading}
          >
            {years.length === 0 ? <option value="">Belum ada tahun ajaran</option> : null}
            {years.map((year) => (
              <option key={year.id} value={year.id}>
                {year.name} ({year.start_date} sampai {year.end_date}){year.is_active ? " - aktif" : ""}
              </option>
            ))}
          </select>
          {yearsQuery.isError ? <span className="field-error">Tahun ajaran gagal dimuat.</span> : null}
        </div>

        <fieldset className="form-field form-field-full wizard-modes">
          <legend className="field-label">Cara menyiapkan</legend>
          <div className="wizard-mode-grid">
            {modeMeta.map((item) => {
              const Icon = item.icon;
              const disabled = isBusy || (item.value === "empty" && Boolean(targetYear));
              return (
                <label key={item.value} className={mode === item.value ? "wizard-mode selected" : "wizard-mode"}>
                  <input
                    type="radio"
                    name="wizard-mode"
                    value={item.value}
                    checked={mode === item.value}
                    onChange={() => setMode(item.value)}
                    disabled={disabled}
                  />
                  <Icon size={17} aria-hidden="true" />
                  <span>
                    <strong>{item.label}</strong>
                    <small>{item.hint}</small>
                  </span>
                </label>
              );
            })}
          </div>
        </fieldset>

        <div className="form-field form-field-full">
          <label className="field-label" htmlFor="wizard-target">Tahun ajaran tujuan</label>
          <select
            id="wizard-target"
            value={targetChoice}
            onChange={(event) => {
              setTargetChoice(event.target.value);
              if (event.target.value !== "new" && mode === "empty") setMode("continue");
            }}
            disabled={isBusy}
          >
            <option value="new">Buat tahun ajaran baru</option>
            {targetOptions.map((year) => (
              <option key={year.id} value={year.id}>
                Gunakan {year.name} ({year.start_date} sampai {year.end_date})
              </option>
            ))}
          </select>
          <span className="field-hint">
            Pilih tahun yang sudah dibuat bila periodenya sudah ada, misalnya Genap yang masih kosong.
          </span>
        </div>

        {targetYear ? (
          <div className="alert-warning form-field-full" role="status">
            <span>
              Memakai tahun ajaran <strong>{targetYear.name}</strong> ({targetYear.start_date} sampai{" "}
              {targetYear.end_date}). Nama dan tanggal tidak diubah.
            </span>
          </div>
        ) : (
          <>
            <div className="form-field form-field-full">
              <label className="field-label" htmlFor="wizard-name">Nama tahun ajaran</label>
              <input
                id="wizard-name"
                value={name}
                onChange={(event) => setName(event.target.value)}
                maxLength={32}
                disabled={isBusy}
              />
            </div>
            <div className="form-field">
              <label className="field-label" htmlFor="wizard-start">Tanggal mulai</label>
              <input
                id="wizard-start"
                type="date"
                value={startDate}
                onChange={(event) => setStartDate(event.target.value)}
                disabled={isBusy}
              />
            </div>
            <div className="form-field">
              <label className="field-label" htmlFor="wizard-end">Tanggal selesai</label>
              <input
                id="wizard-end"
                type="date"
                value={endDate}
                onChange={(event) => setEndDate(event.target.value)}
                disabled={isBusy}
              />
            </div>
          </>
        )}

        <label className="form-check form-field-full">
          <input
            type="checkbox"
            checked={activate}
            onChange={(event) => setActivate(event.target.checked)}
            disabled={isBusy}
          />
          <span>Aktifkan tahun ajaran ini setelah selesai disiapkan</span>
        </label>

        {effectiveMode !== "empty" ? (
          <section className="wizard-preview form-field-full" aria-labelledby="wizard-preview-title">
            <h3 id="wizard-preview-title">
              <ListChecks size={16} aria-hidden="true" /> Pratinjau pemetaan
            </h3>
            {previewQuery.isLoading ? (
              <p className="loading-block">Menghitung kelas dan siswa...</p>
            ) : previewQuery.isError ? (
              <p className="alert-error" role="alert">Pratinjau gagal dimuat.</p>
            ) : preview && preview.classes.length > 0 ? (
              <div className="wizard-table-wrap">
                <table className="wizard-table">
                  <thead>
                    <tr>
                      <th>Kelas sumber</th>
                      <th>Siswa</th>
                      <th>Kelas tujuan</th>
                      <th>Tingkat</th>
                    </tr>
                  </thead>
                  <tbody>
                    {preview.classes.map((row) => (
                      <tr key={row.source_class_id}>
                        <td>{row.name}</td>
                        <td>{row.student_count}</td>
                        <td>{row.suggested_action === "graduate" ? "Lulus, tidak didaftarkan" : row.suggested_name}</td>
                        <td>{row.suggested_action === "graduate" ? "-" : row.suggested_grade}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="muted">Tahun sumber belum memiliki kelas.</p>
            )}
          </section>
        ) : null}

        {serverError ? <p className="alert-error form-field-full" role="alert">{serverError}</p> : null}

        <div className="modal-actions form-field-full">
          <button type="button" className="button-quiet" onClick={onClose} disabled={isBusy}>
            Batal
          </button>
          <button type="submit" className="button-primary" disabled={!canSubmit}>
            {isBusy ? "Menyiapkan..." : "Siapkan tahun ajaran"}
          </button>
        </div>
      </form>
    </Modal>
  );
}
