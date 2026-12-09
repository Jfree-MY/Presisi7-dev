import { newUuid } from "../../lib/uuid";
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  LockKeyhole,
  Plus,
  Trash2,
} from "lucide-react";
import { getSupabase } from "../../lib/supabase";
import { unwrapRpc } from "../../lib/rpc";
import type { Database } from "../../lib/database.types";
import { HolidayDialog } from "./holiday-dialog";
import { WeekendDialog } from "./weekend-dialog";
import { DeleteDialog } from "../master-data/delete-dialog";

type AppRole = Database["public"]["Enums"]["app_role"];
type CalendarEntry = Database["public"]["Tables"]["school_calendar"]["Row"];

const monthFormatter = new Intl.DateTimeFormat("id-ID", {
  month: "long",
  year: "numeric",
  timeZone: "UTC",
});

const dateFormatter = new Intl.DateTimeFormat("id-ID", {
  weekday: "long",
  day: "numeric",
  month: "long",
  year: "numeric",
  timeZone: "UTC",
});

const weekdayLabels = ["Senin", "Selasa", "Rabu", "Kamis", "Jumat", "Sabtu", "Minggu"];

function isoDate(date: Date): string {
  return date.toISOString().slice(0, 10);
}

function typeLabel(type: CalendarEntry["day_type"]): string {
  if (type === "holiday") return "Libur";
  if (type === "no_school") return "Tanpa KBM";
  return "Jadwal khusus";
}

export function CalendarPage() {
  const queryClient = useQueryClient();
  const [cursor, setCursor] = useState(() => {
    const now = new Date();
    return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
  });
  const [holidayOpen, setHolidayOpen] = useState(false);
  const [holidayDate, setHolidayDate] = useState("");
  const [weekendOpen, setWeekendOpen] = useState(false);
  const [deleteEntry, setDeleteEntry] = useState<CalendarEntry | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const year = cursor.getUTCFullYear();
  const month = cursor.getUTCMonth();
  const monthStart = new Date(Date.UTC(year, month, 1));
  const monthEnd = new Date(Date.UTC(year, month + 1, 0));
  const startIso = isoDate(monthStart);
  const endIso = isoDate(monthEnd);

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
        .select("id,name,start_date,end_date")
        .eq("is_active", true)
        .maybeSingle();
      if (error) throw error;
      return data;
    },
  });

  const activeYear = yearQuery.data;

  const calendarQuery = useQuery({
    queryKey: ["calendar", startIso, endIso],
    enabled: isAllowed,
    queryFn: async () => {
      const { data, error } = await getSupabase()
        .from("school_calendar")
        .select("id,calendar_date,day_type,description,schedule_id")
        .gte("calendar_date", startIso)
        .lte("calendar_date", endIso)
        .order("calendar_date");
      if (error) throw error;
      return (data ?? []) as CalendarEntry[];
    },
  });

  const weekendCountQuery = useQuery({
    queryKey: ["calendar", "weekend-count", activeYear?.id ?? "none"],
    enabled: isAllowed && Boolean(activeYear),
    queryFn: async () => {
      if (!activeYear) return 0;
      const { count, error } = await getSupabase()
        .from("school_calendar")
        .select("id", { count: "exact", head: true })
        .eq("description", "Libur akhir pekan")
        .gte("calendar_date", activeYear.start_date)
        .lte("calendar_date", activeYear.end_date);
      if (error) throw error;
      return count ?? 0;
    },
  });

  const entries = calendarQuery.data ?? [];
  const entryByDate = new Map(entries.map((entry) => [entry.calendar_date, entry]));

  const firstWeekday = monthStart.getUTCDay();
  const leading = (firstWeekday + 6) % 7;
  const daysInMonth = monthEnd.getUTCDate();
  const cells: Array<string | null> = [
    ...Array.from({ length: leading }, () => null),
    ...Array.from({ length: daysInMonth }, (_, index) =>
      isoDate(new Date(Date.UTC(year, month, index + 1))),
    ),
  ];
  while (cells.length % 7 !== 0) cells.push(null);

  const handleDelete = async (reason: string) => {
    if (!deleteEntry) return;
    const { data, error } = await getSupabase().rpc("rpc_delete_calendar_entry", {
      p_calendar_id: deleteEntry.id,
      p_reason: reason,
      p_idempotency_key: newUuid(),
    });
    if (error) throw error;
    unwrapRpc<{ id: string }>(data);
    await queryClient.invalidateQueries({ queryKey: ["calendar"] });
    setNotice(`Entri ${dateFormatter.format(new Date(`${deleteEntry.calendar_date}T00:00:00Z`))} dihapus.`);
    setDeleteEntry(null);
  };

  if (roleQuery.isLoading) {
    return (
      <section className="page-content calendar-page" aria-busy="true">
        <div className="loading-block">Memeriksa akses akun...</div>
      </section>
    );
  }

  if (roleQuery.isError) {
    return (
      <section className="page-content calendar-page">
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
      <section className="page-content calendar-page">
        <header className="page-heading">
          <div>
            <p className="eyebrow">KALENDER</p>
            <h1>Kalender sekolah</h1>
          </div>
        </header>
        <div className="panel empty-panel">
          <LockKeyhole size={26} aria-hidden="true" />
          <h2>Akses kalender dibatasi</h2>
          <p className="muted">Halaman ini hanya untuk admin dan petugas TU.</p>
        </div>
      </section>
    );
  }

  return (
    <section className="page-content calendar-page">
      <header className="page-heading">
        <div>
          <p className="eyebrow">KALENDER</p>
          <h1>Kalender sekolah</h1>
          <p className="muted">
            Hari libur di sini dipakai oleh scan, pengajuan izin, dan job alpa. Libur akhir pekan dapat dibuat sekaligus.
          </p>
        </div>
        <div className="panel-actions">
          <button type="button" className="button-quiet" onClick={() => setWeekendOpen(true)}>
            <CalendarDays size={16} aria-hidden="true" /> Libur akhir pekan
          </button>
          <button type="button" className="button-outline" onClick={() => { setHolidayDate(""); setHolidayOpen(true); }}>
            <Plus size={16} aria-hidden="true" /> Tambah libur
          </button>
        </div>
      </header>

      {notice ? <p className="alert-success" role="status">{notice}</p> : null}

      {activeYear && (weekendCountQuery.data ?? 0) === 0 ? (
        <div className="alert-warning" role="status">
          <CalendarDays size={17} aria-hidden="true" />
          <span>Libur akhir pekan belum diterapkan untuk {activeYear.name}. Terapkan agar Sabtu/Minggu tidak dihitung sebagai hari belajar.</span>
        </div>
      ) : null}

      <section className="panel" aria-labelledby="calendar-month-title">
        <div className="calendar-toolbar">
          <button
            type="button"
            className="icon-button"
            aria-label="Bulan sebelumnya"
            onClick={() => setCursor(new Date(Date.UTC(year, month - 1, 1)))}
          >
            <ChevronLeft size={18} aria-hidden="true" />
          </button>
          <h2 id="calendar-month-title">{monthFormatter.format(monthStart)}</h2>
          <button
            type="button"
            className="icon-button"
            aria-label="Bulan berikutnya"
            onClick={() => setCursor(new Date(Date.UTC(year, month + 1, 1)))}
          >
            <ChevronRight size={18} aria-hidden="true" />
          </button>
        </div>

        {calendarQuery.isLoading ? (
          <p className="loading-block">Memuat kalender...</p>
        ) : calendarQuery.isError ? (
          <div className="inline-error" role="alert">
            <p>Kalender gagal dimuat.</p>
            <button type="button" className="button-quiet" onClick={() => void calendarQuery.refetch()}>Coba lagi</button>
          </div>
        ) : (
          <div className="calendar-grid" role="grid" aria-label={`Kalender ${monthFormatter.format(monthStart)}`}>
            {weekdayLabels.map((label) => (
              <div key={label} className="calendar-weekday" role="columnheader">{label}</div>
            ))}
            {cells.map((date, index) => {
              if (!date) {
                return <div key={`empty-${index}`} className="calendar-cell calendar-empty" aria-hidden="true" />;
              }
              const entry = entryByDate.get(date);
              const dayNumber = Number(date.slice(8, 10));
              const isoDay = new Date(`${date}T00:00:00Z`).getUTCDay();
              const isWeekend = isoDay === 0 || isoDay === 6;
              return (
                <button
                  type="button"
                  key={date}
                  className={[
                    "calendar-cell",
                    isWeekend ? "calendar-weekend" : "",
                    entry ? `calendar-${entry.day_type}` : "",
                  ].filter(Boolean).join(" ")}
                  aria-label={`${dateFormatter.format(new Date(`${date}T00:00:00Z`))}${entry ? `, ${typeLabel(entry.day_type)}` : ""}. Tambah libur.`}
                  onClick={() => {
                    setHolidayDate(date);
                    setHolidayOpen(true);
                  }}
                >
                  <span className="calendar-date">{dayNumber}</span>
                  {entry ? (
                    <>
                      <span className="calendar-badge">{typeLabel(entry.day_type)}</span>
                      <span className="calendar-description">{entry.description}</span>
                    </>
                  ) : isWeekend ? (
                    <span className="calendar-hint">Akhir pekan</span>
                  ) : null}
                </button>
              );
            })}
          </div>
        )}
      </section>

      <section className="panel" aria-labelledby="calendar-list-title">
        <div className="panel-head">
          <div>
            <h2 id="calendar-list-title">Entri bulan ini</h2>
            <p className="muted">{entries.length} entri kalender pada {monthFormatter.format(monthStart)}.</p>
          </div>
        </div>

        {entries.length === 0 ? (
          <div className="empty-panel empty-panel-compact">
            <CalendarDays size={24} aria-hidden="true" />
            <h3>Belum ada libur bulan ini</h3>
            <p className="muted">Tambahkan libur atau terapkan libur akhir pekan untuk tahun ajaran aktif.</p>
          </div>
        ) : (
          <ul className="calendar-list">
            {entries.map((entry) => (
              <li key={entry.id}>
                <div>
                  <strong>{dateFormatter.format(new Date(`${entry.calendar_date}T00:00:00Z`))}</strong>
                  <span>{entry.description}</span>
                </div>
                <span className={`status-pill ${entry.day_type === "holiday" ? "status-active" : "status-inactive"}`}>
                  {typeLabel(entry.day_type)}
                </span>
                <button
                  type="button"
                  className="icon-button danger-icon"
                  aria-label={`Hapus entri ${dateFormatter.format(new Date(`${entry.calendar_date}T00:00:00Z`))}`}
                  onClick={() => setDeleteEntry(entry)}
                >
                  <Trash2 size={15} aria-hidden="true" />
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>

      <HolidayDialog
        open={holidayOpen}
        onClose={() => setHolidayOpen(false)}
        onSaved={(message) => {
          setNotice(message);
        }}
        defaultDate={holidayDate}
      />
      <WeekendDialog
        open={weekendOpen}
        onClose={() => setWeekendOpen(false)}
        onSaved={(message) => {
          setNotice(message);
          void weekendCountQuery.refetch();
        }}
        academicYearId={activeYear?.id ?? null}
        academicYearName={activeYear?.name ?? null}
      />
      <DeleteDialog
        open={deleteEntry !== null}
        onClose={() => setDeleteEntry(null)}
        title="Hapus entri kalender"
        description={
          deleteEntry
            ? `${dateFormatter.format(new Date(`${deleteEntry.calendar_date}T00:00:00Z`))}: ${deleteEntry.description}.`
            : ""
        }
        confirmLabel="Hapus entri"
        onConfirm={handleDelete}
      />
    </section>
  );
}


