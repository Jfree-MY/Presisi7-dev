import { useQuery } from "@tanstack/react-query";
import { getSupabase } from "../../lib/supabase";
import { unwrapRpc } from "../../lib/rpc";
import type { AppRole } from "../master-data/queries";
import {
  toReportSignature,
  type ReportSignature,
  type SchoolSignatureSettings,
} from "./signature";
import type { AttendanceDeleteImpact, AttendanceDeleteResult } from "./delete-range";

export type ReportClass = { id: string; name: string };

export type AttendanceStatus =
  | "hadir"
  | "terlambat"
  | "izin"
  | "sakit"
  | "alpa"
  | "bolos";

export type DailyReportRow = {
  student_id: string;
  student_name: string;
  nis: string;
  class_id: string;
  class_name: string;
  status: AttendanceStatus | null;
  check_in: string | null;
  check_out: string | null;
  notes: string | null;
};

export type DailyReportData = {
  date: string;
  class_id: string | null;
  day_type: string | null;
  rows: DailyReportRow[];
  total: number;
};

export type MonthlyReportRow = {
  student_id: string;
  student_name: string;
  nis: string;
  class_id: string;
  class_name: string;
  statuses: Record<string, AttendanceStatus>;
  hadir: number;
  terlambat: number;
  izin: number;
  sakit: number;
  alpa: number;
  bolos: number;
  recorded: number;
  attendance_rate: number | string | null;
};

export type MonthlyReportData = {
  month: string;
  start_date: string;
  end_date: string;
  days: number;
  class_id: string | null;
  rows: MonthlyReportRow[];
  day_types: Record<string, string>;
  total: number;
};

export type SummaryRow = {
  attendance_date: string;
  class_id: string;
  class_name: string;
  status: AttendanceStatus;
  total: number;
};

export type RecapRow = {
  student_id: string;
  student_name: string;
  nis: string;
  class_name: string;
  hadir: number;
  terlambat: number;
  izin: number;
  sakit: number;
  alpa: number;
  bolos: number;
  total: number;
  attendance_rate: number | string | null;
};

export function useReportSignature(enabled: boolean) {
  return useQuery({
    queryKey: ["report-signature"],
    enabled,
    staleTime: 5 * 60_000,
    queryFn: async (): Promise<ReportSignature> => {
      const { data, error } = await getSupabase()
        .from("school_settings")
        .select(
          "report_place,tu_officer_name,tu_officer_nip,student_affairs_name,student_affairs_nip,principal_name,principal_nip",
        )
        .eq("id", 1)
        .maybeSingle();
      if (error) throw error;
      return toReportSignature(data as SchoolSignatureSettings | null);
    },
  });
}

export function useMyRole() {
  return useQuery({
    queryKey: ["my-role"],
    queryFn: async (): Promise<AppRole | null> => {
      const { data, error } = await getSupabase().rpc("get_my_role");
      if (error) throw error;
      return (data ?? null) as AppRole | null;
    },
  });
}

export function useReportClasses(enabled: boolean) {
  return useQuery({
    queryKey: ["report-classes"],
    enabled,
    queryFn: async (): Promise<ReportClass[]> => {
      const client = getSupabase();
      const { data: year, error: yearError } = await client
        .from("academic_years")
        .select("id")
        .eq("is_active", true)
        .maybeSingle();
      if (yearError) throw yearError;
      if (!year?.id) return [];
      const { data, error } = await client
        .from("classes")
        .select("id,name")
        .eq("academic_year_id", year.id)
        .order("name");
      if (error) throw error;
      return (data ?? []) as ReportClass[];
    },
  });
}

export { useSchoolFormula } from "../../lib/school-settings";

type DailyFilters = {
  date: string;
  classId: string;
  search: string;
  limit?: number;
  offset?: number;
};

export async function fetchDailyReport(filters: DailyFilters): Promise<DailyReportData> {
  const search = filters.search.trim();
  const { data, error } = await getSupabase().rpc("rpc_attendance_daily_report", {
    p_date: filters.date,
    ...(filters.classId ? { p_class_id: filters.classId } : {}),
    ...(search ? { p_search: search } : {}),
    p_limit: filters.limit ?? 500,
    p_offset: filters.offset ?? 0,
  });
  if (error) throw error;
  return unwrapRpc<DailyReportData>(data);
}

export function useDailyReport(filters: DailyFilters, enabled: boolean) {
  return useQuery({
    queryKey: ["attendance-daily", filters.date, filters.classId, filters.search],
    enabled: enabled && Boolean(filters.date),
    queryFn: () => fetchDailyReport(filters),
  });
}

type MonthlyFilters = {
  month: string;
  classId: string;
  search: string;
  limit?: number;
  offset?: number;
};

export async function fetchMonthlyReport(filters: MonthlyFilters): Promise<MonthlyReportData> {
  const search = filters.search.trim();
  const { data, error } = await getSupabase().rpc("rpc_attendance_monthly_report", {
    p_month: `${filters.month}-01`,
    ...(filters.classId ? { p_class_id: filters.classId } : {}),
    ...(search ? { p_search: search } : {}),
    p_limit: filters.limit ?? 500,
    p_offset: filters.offset ?? 0,
  });
  if (error) throw error;
  return unwrapRpc<MonthlyReportData>(data);
}

export function useMonthlyReport(filters: MonthlyFilters, enabled: boolean) {
  return useQuery({
    queryKey: ["attendance-monthly", filters.month, filters.classId, filters.search],
    enabled: enabled && Boolean(filters.month),
    queryFn: () => fetchMonthlyReport(filters),
  });
}

export async function fetchAllRangeRecap(filters: {
  startDate: string;
  endDate: string;
  classId: string;
  search: string;
}): Promise<RecapRow[]> {
  const rows: RecapRow[] = [];
  const pageSize = 200;
  let offset = 0;
  while (true) {
    const search = filters.search.trim();
    const { data, error } = await getSupabase().rpc("rpc_attendance_student_recap", {
      p_start_date: filters.startDate,
      p_end_date: filters.endDate,
      ...(filters.classId ? { p_class_id: filters.classId } : {}),
      ...(search ? { p_search: search } : {}),
      p_limit: pageSize,
      p_offset: offset,
    });
    if (error) throw error;
    const payload = unwrapRpc<{ rows: RecapRow[]; total: number }>(data);
    rows.push(...payload.rows);
    if (rows.length >= payload.total || payload.rows.length === 0) break;
    if (rows.length >= 5000) {
      throw new Error("Data lebih dari 5000 siswa. Persempit rentang atau filter kelas.");
    }
    offset += pageSize;
  }
  return rows;
}

export async function fetchAttendanceDeleteImpact(
  startDate: string,
  endDate: string,
  classId?: string,
): Promise<AttendanceDeleteImpact> {
  const { data, error } = await getSupabase().rpc("rpc_attendance_delete_impact", {
    p_start_date: startDate,
    p_end_date: endDate,
    ...(classId ? { p_class_id: classId } : {}),
  });
  if (error) throw error;
  return unwrapRpc<AttendanceDeleteImpact>(data);
}

export async function deleteAttendanceRange(input: {
  startDate: string;
  endDate: string;
  classId?: string;
  reason: string;
  confirmation: string;
  idempotencyKey: string;
}): Promise<AttendanceDeleteResult> {
  const { data, error } = await getSupabase().rpc("rpc_delete_attendance_range", {
    p_start_date: input.startDate,
    p_end_date: input.endDate,
    ...(input.classId ? { p_class_id: input.classId } : {}),
    p_reason: input.reason,
    p_confirmation: input.confirmation,
    p_idempotency_key: input.idempotencyKey,
  });
  if (error) throw error;
  return unwrapRpc<AttendanceDeleteResult>(data);
}

export function useAttendanceRange(filters: {
  startDate: string;
  endDate: string;
  classId: string;
  search: string;
  page: number;
  pageSize: number;
}) {
  const rangeValid = Boolean(
    filters.startDate && filters.endDate && filters.endDate >= filters.startDate,
  );

  const summaryQuery = useQuery({
    queryKey: ["attendance-summary", filters.startDate, filters.endDate, filters.classId],
    enabled: rangeValid,
    queryFn: async () => {
      const { data, error } = await getSupabase().rpc("rpc_school_attendance_summary", {
        p_start_date: filters.startDate,
        p_end_date: filters.endDate,
        ...(filters.classId ? { p_class_id: filters.classId } : {}),
      });
      if (error) throw error;
      return unwrapRpc<{ rows: SummaryRow[]; totals: Record<string, number> }>(data);
    },
  });

  const recapQuery = useQuery({
    queryKey: [
      "attendance-recap",
      filters.startDate,
      filters.endDate,
      filters.classId,
      filters.search,
      filters.page,
    ],
    enabled: rangeValid,
    queryFn: async () => {
      const search = filters.search.trim();
      const { data, error } = await getSupabase().rpc("rpc_attendance_student_recap", {
        p_start_date: filters.startDate,
        p_end_date: filters.endDate,
        ...(filters.classId ? { p_class_id: filters.classId } : {}),
        ...(search ? { p_search: search } : {}),
        p_limit: filters.pageSize,
        p_offset: (filters.page - 1) * filters.pageSize,
      });
      if (error) throw error;
      return unwrapRpc<{ rows: RecapRow[]; total: number }>(data);
    },
  });

  return { rangeValid, summaryQuery, recapQuery };
}
