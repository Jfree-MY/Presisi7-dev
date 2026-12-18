import { useQuery } from "@tanstack/react-query";
import { getSupabase } from "../../lib/supabase";
import { unwrapRpc } from "../../lib/rpc";
import type {
  LeaveRequestDeleteImpact,
  LeaveRequestDeleteResult,
} from "./delete-requests-range";

export type LeaveRequestType = "izin" | "sakit";
export type LeaveRequestStatus = "pending" | "approved" | "rejected";
export type LeaveDayPart = "full_day" | "late_arrival" | "early_leave";

export const dayPartLabels: Record<LeaveDayPart, string> = {
  full_day: "Sehari penuh",
  late_arrival: "Datang terlambat",
  early_leave: "Pulang lebih awal",
};

export function describeDayPart(dayPart: LeaveDayPart, partialAt: string | null): string {
  if (dayPart === "late_arrival" && partialAt) return `Datang paling lambat ${partialAt}`;
  if (dayPart === "early_leave" && partialAt) return `Pulang mulai ${partialAt}`;
  return "Sehari penuh";
}

export type LeaveRequestRow = {
  request_id: string;
  student_id: string;
  student_name: string;
  nis: string;
  class_name: string;
  request_type: LeaveRequestType;
  day_part: LeaveDayPart;
  partial_at: string | null;
  start_date: string;
  end_date: string;
  reason: string;
  status: LeaveRequestStatus;
  review_notes: string | null;
  verification_notes: string | null;
  created_at: string;
  reviewed_at: string | null;
  verified_at: string | null;
  submitted_by_name: string;
  reviewed_by_name: string;
  verified_by_name: string;
  verification_stage: "awaiting_homeroom" | "awaiting_final" | "done";
  attachment_path: string | null;
  has_attachment: boolean;
};

export type LeaveRequestDeleteFilters = {
  status: LeaveRequestStatus | "all";
  requestType: LeaveRequestType | "all";
  classId: string;
};

export async function fetchRequestDeleteImpact(
  startDate: string,
  endDate: string,
  filters: LeaveRequestDeleteFilters,
): Promise<LeaveRequestDeleteImpact> {
  const { data, error } = await getSupabase().rpc("rpc_request_delete_impact", {
    p_start_date: startDate,
    p_end_date: endDate,
    p_status: filters.status,
    p_request_type: filters.requestType,
    ...(filters.classId ? { p_class_id: filters.classId } : {}),
  });
  if (error) throw error;
  return unwrapRpc<LeaveRequestDeleteImpact>(data);
}

export async function deleteAttendanceRequestsRange(input: {
  startDate: string;
  endDate: string;
  status: LeaveRequestStatus | "all";
  requestType: LeaveRequestType | "all";
  classId: string;
  reason: string;
  confirmation: string;
  idempotencyKey: string;
}): Promise<LeaveRequestDeleteResult> {
  const { data, error } = await getSupabase().rpc("rpc_delete_attendance_requests_range", {
    p_start_date: input.startDate,
    p_end_date: input.endDate,
    p_status: input.status,
    p_request_type: input.requestType,
    ...(input.classId ? { p_class_id: input.classId } : {}),
    p_reason: input.reason,
    p_confirmation: input.confirmation,
    p_idempotency_key: input.idempotencyKey,
  });
  if (error) throw error;
  return unwrapRpc<LeaveRequestDeleteResult>(data);
}

export type LeaveRequestFilters = {
  status: LeaveRequestStatus | "all";
  requestType: LeaveRequestType | "all";
  search: string;
  classId: string;
  startDate: string;
  endDate: string;
  page: number;
  pageSize: number;
};

export type LeaveStudent = {
  studentId: string;
  studentName: string;
  className: string;
  nis: string;
};

export function useLeaveRequests(filters: LeaveRequestFilters, enabled = true) {
  return useQuery({
    queryKey: [
      "leave-requests",
      filters.status,
      filters.requestType,
      filters.search,
      filters.classId,
      filters.startDate,
      filters.endDate,
      filters.page,
      filters.pageSize,
    ],
    enabled,
    queryFn: async () => {
      const { data, error } = await getSupabase().rpc("rpc_list_attendance_requests", {
        p_status: filters.status,
        p_request_type: filters.requestType,
        ...(filters.search.trim() ? { p_search: filters.search.trim() } : {}),
        ...(filters.classId ? { p_class_id: filters.classId } : {}),
        ...(filters.startDate && filters.endDate
          ? { p_start_date: filters.startDate, p_end_date: filters.endDate }
          : {}),
        p_limit: filters.pageSize,
        p_offset: (filters.page - 1) * filters.pageSize,
      });
      if (error) throw error;
      return unwrapRpc<{ requests: LeaveRequestRow[]; total: number }>(data);
    },
  });
}

export type RequestClassOption = {
  id: string;
  name: string;
  academicYearName: string | null;
};

export function useRequestClasses(enabled: boolean) {
  return useQuery({
    queryKey: ["request-classes"],
    enabled,
    queryFn: async (): Promise<RequestClassOption[]> => {
      const { data, error } = await getSupabase()
        .from("classes")
        .select("id,name,academic_years(name)")
        .order("name");
      if (error) throw error;
      const rows = (data ?? []) as unknown as Array<{
        id: string;
        name: string;
        academic_years: { name: string } | null;
      }>;
      return rows.map((row) => ({
        id: row.id,
        name: row.name,
        academicYearName: row.academic_years?.name ?? null,
      }));
    },
  });
}

type EnrollmentRow = {
  student_id: string;
  students: { id: string; full_name: string; is_active: boolean } | null;
  classes: { id: string; name: string } | null;
};

export function useLeaveStudents(enabled: boolean) {
  return useQuery({
    queryKey: ["leave-students"],
    enabled,
    queryFn: async (): Promise<LeaveStudent[]> => {
      const client = getSupabase();
      const { data: year, error: yearError } = await client
        .from("academic_years")
        .select("id")
        .eq("is_active", true)
        .maybeSingle();
      if (yearError) throw yearError;
      if (!year?.id) return [];

      const { data, error } = await client
        .from("student_enrollments")
        .select("student_id, students!inner(id,full_name,is_active), classes!inner(id,name)")
        .eq("academic_year_id", year.id)
        .eq("is_active", true);
      if (error) throw error;

      const rows = (data ?? []) as unknown as EnrollmentRow[];
      const seen = new Map<string, LeaveStudent>();
      for (const row of rows) {
        if (!row.students?.is_active) continue;
        if (seen.has(row.student_id)) continue;
        seen.set(row.student_id, {
          studentId: row.student_id,
          studentName: row.students.full_name,
          className: row.classes?.name ?? "-",
          nis: "",
        });
      }
      return [...seen.values()].sort(
        (left, right) =>
          left.className.localeCompare(right.className) ||
          left.studentName.localeCompare(right.studentName),
      );
    },
  });
}
