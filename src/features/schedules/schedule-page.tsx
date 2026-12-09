import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { AlertTriangle, CalendarClock, Clock, LockKeyhole, RefreshCw } from "lucide-react";
import { getSupabase } from "../../lib/supabase";
import type { Database } from "../../lib/database.types";
import { ScheduleDialog, type ScheduleRow } from "./schedule-dialog";

type AppRole = Database["public"]["Enums"]["app_role"];
type ClassRow = Database["public"]["Tables"]["classes"]["Row"];

const days = [
  { value: 1, label: "Senin" },
  { value: 2, label: "Selasa" },
  { value: 3, label: "Rabu" },
  { value: 4, label: "Kamis" },
  { value: 5, label: "Jumat" },
  { value: 6, label: "Sabtu" },
  { value: 7, label: "Minggu" },
];

function shortTime(value: string | null): string {
  return value ? value.slice(0, 5) : "-";
}

export function SchedulePage() {
  const [selected, setSelected] = useState("default");
  const [dialog, setDialog] = useState<{ day: number; existing: ScheduleRow | null } | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const roleQuery = useQuery({
    queryKey: ["my-role"],
    queryFn: async () => {
      const { data, error } = await getSupabase().rpc("get_my_role");
      if (error) throw error;
      return (data ?? null) as AppRole | null;
    },
  });

  const isAllowed = roleQuery.data === "admin" || roleQuery.data === "petugas_tu";

  const yearsQuery = useQuery({
    queryKey: ["academic-years"],
    enabled: isAllowed,
    queryFn: async () => {
      const { data, error } = await getSupabase()
        .from("academic_years")
        .select("id,name,is_active")
        .eq("is_active", true)
        .maybeSingle();
      if (error) throw error;
      return data;
    },
  });

  const activeYear = yearsQuery.data;

  const classesQuery = useQuery({
    queryKey: ["classes", activeYear?.id ?? "none"],
    enabled: isAllowed && Boolean(activeYear),
    queryFn: async () => {
      if (!activeYear?.id) return [];
      const { data, error } = await getSupabase()
        .from("classes")
        .select("id,name,grade_level")
        .eq("academic_year_id", activeYear.id)
        .order("grade_level")
        .order("name");
      if (error) throw error;
      return (data ?? []) as ClassRow[];
    },
  });

  const classes = classesQuery.data ?? [];
  const selectedClass = classes.find((item) => item.id === selected) ?? null;
  const isDefault = selected === "default";

  useEffect(() => {
    if (selected !== "default" && !classesQuery.isLoading && !classes.some((item) => item.id === selected)) {
      setSelected("default");
    }
  }, [classes, classesQuery.isLoading, selected]);

  const scheduleQuery = useQuery({
    queryKey: ["schedules", isDefault ? "default" : selected],
    enabled: isAllowed,
    queryFn: async () => {
      let request = getSupabase()
        .from("schedules")
        .select("*")
        .eq("is_active", true)
        .order("day_of_week");

      request = isDefault
        ? request.is("class_id", null)
        : request.eq("class_id", selected);

      const { data, error } = await request;
      if (error) throw error;
      return (data ?? []) as ScheduleRow[];
    },
  });

  const schedules = scheduleQuery.data ?? [];
  const className = isDefault ? "Default sekolah" : selectedClass?.name ?? "Kelas";

  if (roleQuery.isLoading) {
    return (
      <section className="page-content schedule-page" aria-busy="true">
        <div className="loading-block">Memeriksa akses akun...</div>
      </section>
    );
  }

  if (roleQuery.isError) {
    return (
      <section className="page-content schedule-page">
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
      <section className="page-content schedule-page">
        <header className="page-heading">
          <div>
            <p className="eyebrow">JADWAL</p>
            <h1>Jadwal kehadiran</h1>
          </div>
        </header>
        <div className="panel empty-panel">
          <LockKeyhole size={26} aria-hidden="true" />
          <h2>Akses jadwal dibatasi</h2>
          <p className="muted">Halaman ini hanya untuk admin dan petugas TU.</p>
        </div>
      </section>
    );
  }

  return (
    <section className="page-content schedule-page">
      <header className="page-heading">
        <div>
          <p className="eyebrow">JADWAL</p>
          <h1>Jadwal kehadiran</h1>
          <p className="muted">
            Atur jam masuk dan pulang per hari. Jadwal kelas dipakai lebih dulu, lalu default sekolah.
          </p>
        </div>
      </header>

      {notice ? <p className="alert-success" role="status">{notice}</p> : null}

      <section className="panel" aria-labelledby="schedule-target-title">
        <div className="panel-head">
          <div>
            <h2 id="schedule-target-title">Pilih jadwal</h2>
            <p className="muted">Default sekolah dipakai bila kelas belum punya jadwal pada hari itu.</p>
          </div>
        </div>
        <div className="form-field schedule-select">
          <label className="field-label" htmlFor="schedule-class">Kelas</label>
          <select
            id="schedule-class"
            value={selected}
            onChange={(event) => setSelected(event.target.value)}
            disabled={classesQuery.isLoading}
          >
            <option value="default">Default sekolah</option>
            {classes.map((item) => (
              <option key={item.id} value={item.id}>{item.name}</option>
            ))}
          </select>
          {classes.length === 0 ? (
            <span className="field-hint">Belum ada kelas pada tahun ajaran aktif. Default sekolah tetap dapat diatur.</span>
          ) : null}
        </div>
      </section>

      <section className="panel" aria-labelledby="schedule-days-title">
        <div className="panel-head">
          <div>
            <h2 id="schedule-days-title">{className}</h2>
            <p className="muted">Jadwal aktif per hari dalam zona waktu Asia/Jakarta.</p>
          </div>
          <button type="button" className="button-quiet button-compact" onClick={() => void scheduleQuery.refetch()}>
            <RefreshCw size={15} aria-hidden="true" /> Muat ulang
          </button>
        </div>

        {scheduleQuery.isLoading ? (
          <p className="loading-block">Memuat jadwal...</p>
        ) : scheduleQuery.isError ? (
          <div className="inline-error" role="alert">
            <p>Jadwal gagal dimuat.</p>
            <button type="button" className="button-quiet" onClick={() => void scheduleQuery.refetch()}>Coba lagi</button>
          </div>
        ) : (
          <ul className="schedule-list">
            {days.map((day) => {
              const row = schedules.find((item) => item.day_of_week === day.value) ?? null;
              return (
                <li key={day.value}>
                  <div className="schedule-day">
                    <CalendarClock size={17} aria-hidden="true" />
                    <strong>{day.label}</strong>
                  </div>
                  {row ? (
                    <div className="schedule-summary">
                      <span><Clock size={14} aria-hidden="true" /> Masuk {shortTime(row.check_in_start)}-{shortTime(row.check_in_end)}</span>
                      <span>Tepat waktu sampai {shortTime(row.on_time_until)} + {row.late_grace_minutes} menit</span>
                      <span>Pulang {shortTime(row.check_out_start)}-{shortTime(row.check_out_end)}</span>
                    </div>
                  ) : (
                    <p className="schedule-empty">Belum diatur.</p>
                  )}
                  <button
                    type="button"
                    className="button-outline button-compact"
                    onClick={() => setDialog({ day: day.value, existing: row })}
                  >
                    {row ? "Ubah" : "Atur"}
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {dialog ? (
        <ScheduleDialog
          open
          onClose={() => setDialog(null)}
          onSaved={(message) => {
            setDialog(null);
            setNotice(message);
            void scheduleQuery.refetch();
          }}
          classId={isDefault ? null : selected}
          className={className}
          dayOfWeek={dialog.day}
          dayLabel={days.find((day) => day.value === dialog.day)?.label ?? ""}
          existing={dialog.existing}
        />
      ) : null}
    </section>
  );
}

