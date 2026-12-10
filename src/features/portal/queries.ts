import { useQuery } from "@tanstack/react-query";
import { getSupabase } from "../../lib/supabase";
import type { Database } from "../../lib/database.types";
import {
  jakartaToday,
  monthBounds,
  type PortalAttendanceRecord,
  type PortalAttendanceStatus,
} from "./summary";

export type AppRole = Database["public"]["Enums"]["app_role"];
export type ScheduleRow = Database["public"]["Tables"]["schedules"]["Row"];
export type CalendarDayType = Database["public"]["Enums"]["calendar_day_type"];

export type PortalProfile = {
  studentId: string;
  nis: string;
  fullName: string;
  isActive: boolean;
  classId: string | null;
  className: string | null;
  academicYearId: string | null;
  academicYearName: string | null;
};

export type PortalDayType = {
  type: CalendarDayType;
  description: string;
};

export type PortalScheduleDay = {
  dayOfWeek: number;
  schedule: ScheduleRow | null;
  source: "class" | "default" | null;
};

const weekdayFormatter = new Intl.DateTimeFormat("id-ID", {
  weekday: "long",
  day: "numeric",
  month: "long",
  year: "numeric",
  timeZone: "UTC",
});

export function formatPortalDate(value: string): string {
  return weekdayFormatter.format(new Date(`${value}T00:00:00Z`));
}

export function formatPortalTime(value: string | null): string {
  if (!value) return "-";
  return new Intl.DateTimeFormat("id-ID", {
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Asia/Jakarta",
  }).format(new Date(value));
}

export function usePortalRole() {
  return useQuery({
    queryKey: ["my-role"],
    queryFn: async (): Promise<AppRole | null> => {
      const { data, error } = await getSupabase().rpc("get_my_role");
      if (error) throw error;
      return (data ?? null) as AppRole | null;
    },
  });
}

export function usePortalProfile(enabled: boolean) {
  return useQuery({
    queryKey: ["portal-profile"],
    enabled,
    queryFn: async (): Promise<PortalProfile | null> => {
      const client = getSupabase();
      const { data: userData, error: userError } = await client.auth.getUser();
      if (userError) throw userError;
      const userId = userData.user?.id;
      if (!userId) return null;

      const { data: student, error: studentError } = await client
        .from("students")
        .select("id,nis,full_name,is_active")
        .eq("user_id", userId)
        .maybeSingle();
      if (studentError) throw studentError;
      if (!student) return null;

      const { data: year, error: yearError } = await client
        .from("academic_years")
        .select("id,name")
        .eq("is_active", true)
        .maybeSingle();
      if (yearError) throw yearError;

      let classId: string | null = null;
      let className: string | null = null;

      if (year?.id) {
        const { data: enrollment, error: enrollmentError } = await client
          .from("student_enrollments")
          .select("class_id, classes!inner(id,name)")
          .eq("student_id", student.id)
          .eq("academic_year_id", year.id)
          .eq("is_active", true)
          .order("effective_from", { ascending: false })
          .limit(1)
          .maybeSingle();
        if (enrollmentError) throw enrollmentError;
        const row = enrollment as unknown as {
          class_id: string;
          classes: { id: string; name: string } | null;
        } | null;
        classId = row?.class_id ?? null;
        className = row?.classes?.name ?? null;
      }

      return {
        studentId: student.id,
        nis: student.nis,
        fullName: student.full_name,
        isActive: student.is_active,
        classId,
        className,
        academicYearId: year?.id ?? null,
        academicYearName: year?.name ?? null,
      };
    },
  });
}

export function usePortalAttendance(studentId: string | null, month: string, enabled: boolean) {
  return useQuery({
    queryKey: ["portal-attendance", studentId, month],
    enabled: enabled && Boolean(studentId),
    queryFn: async () => {
      const { start, end } = monthBounds(month);
      const client = getSupabase();
      const [attendanceResult, calendarResult] = await Promise.all([
        client
          .from("attendance")
          .select("attendance_date,status,check_in_at,check_out_at")
          .eq("student_id", studentId ?? "")
          .gte("attendance_date", start)
          .lte("attendance_date", end)
          .order("attendance_date", { ascending: false }),
        client
          .from("school_calendar")
          .select("calendar_date,day_type,description")
          .gte("calendar_date", start)
          .lte("calendar_date", end),
      ]);

      if (attendanceResult.error) throw attendanceResult.error;
      if (calendarResult.error) throw calendarResult.error;

      const records: PortalAttendanceRecord[] = (attendanceResult.data ?? []).map((row) => ({
        date: row.attendance_date,
        status: row.status as PortalAttendanceStatus,
        checkInAt: row.check_in_at,
        checkOutAt: row.check_out_at,
      }));

      const dayTypes: Record<string, PortalDayType> = {};
      for (const row of calendarResult.data ?? []) {
        dayTypes[row.calendar_date] = {
          type: row.day_type as CalendarDayType,
          description: row.description,
        };
      }

      return { records, dayTypes, start, end };
    },
  });
}

export function usePortalToday(studentId: string | null, enabled: boolean) {
  const today = jakartaToday();
  return useQuery({
    queryKey: ["portal-today", studentId, today],
    enabled: enabled && Boolean(studentId),
    queryFn: async (): Promise<PortalAttendanceRecord | null> => {
      const { data, error } = await getSupabase()
        .from("attendance")
        .select("attendance_date,status,check_in_at,check_out_at")
        .eq("student_id", studentId ?? "")
        .eq("attendance_date", today)
        .maybeSingle();
      if (error) throw error;
      if (!data) return null;
      return {
        date: data.attendance_date,
        status: data.status as PortalAttendanceStatus,
        checkInAt: data.check_in_at,
        checkOutAt: data.check_out_at,
      };
    },
  });
}

export function usePortalSchedule(classId: string | null, enabled: boolean) {
  return useQuery({
    queryKey: ["portal-schedule", classId ?? "none"],
    enabled,
    queryFn: async (): Promise<PortalScheduleDay[]> => {
      const client = getSupabase();
      const classPromise = classId
        ? client
            .from("schedules")
            .select("*")
            .eq("class_id", classId)
            .eq("is_active", true)
        : Promise.resolve({ data: [], error: null });
      const defaultPromise = client
        .from("schedules")
        .select("*")
        .is("class_id", null)
        .eq("is_active", true);

      const [classResult, defaultResult] = await Promise.all([classPromise, defaultPromise]);
      if (classResult.error) throw classResult.error;
      if (defaultResult.error) throw defaultResult.error;

      const byDay = new Map<number, PortalScheduleDay>();
      for (const row of (defaultResult.data ?? []) as ScheduleRow[]) {
        byDay.set(row.day_of_week, { dayOfWeek: row.day_of_week, schedule: row, source: "default" });
      }
      for (const row of (classResult.data ?? []) as ScheduleRow[]) {
        byDay.set(row.day_of_week, { dayOfWeek: row.day_of_week, schedule: row, source: "class" });
      }

      return Array.from({ length: 7 }, (_, index) => {
        const dayOfWeek = index + 1;
        return byDay.get(dayOfWeek) ?? { dayOfWeek, schedule: null, source: null };
      });
    },
  });
}
