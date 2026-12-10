import { useQuery } from "@tanstack/react-query";
import type { Database } from "../../lib/database.types";
import { getSupabase } from "../../lib/supabase";

export type AppRole = Database["public"]["Enums"]["app_role"];
export type AcademicYear = Database["public"]["Tables"]["academic_years"]["Row"];
export type ClassRow = Database["public"]["Tables"]["classes"]["Row"];
export type StudentRow = Database["public"]["Tables"]["students"]["Row"];
export type EnrollmentRow = Pick<
  Database["public"]["Tables"]["student_enrollments"]["Row"],
  "student_id" | "class_id" | "is_active" | "effective_from"
>;

export type StaffRow = {
  id: string;
  full_name: string;
  role: AppRole;
  is_active: boolean;
  email: string | null;
  homeroom_class_count: number;
};

export type MasterFilters = {
  search: string;
  classId: string | null;
  page: number;
  pageSize: number;
};

function escapeSearch(value: string): string {
  return value.replace(/[\\%_,()]/g, " ").trim();
}

export function useMasterData(filters: MasterFilters) {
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
        .select("id,name,start_date,end_date,is_active")
        .order("start_date", { ascending: false });
      if (error) throw error;
      return (data ?? []) as AcademicYear[];
    },
  });

  const activeYear = yearsQuery.data?.find((year) => year.is_active) ?? null;

  const classesQuery = useQuery({
    queryKey: ["classes", activeYear?.id ?? "none"],
    enabled: isAllowed && Boolean(activeYear),
    queryFn: async () => {
      if (!activeYear?.id) return [];
      const { data, error } = await getSupabase()
        .from("classes")
        .select("id,name,grade_level,homeroom_teacher_id")
        .eq("academic_year_id", activeYear?.id ?? "")
        .order("grade_level")
        .order("name");
      if (error) throw error;
      return (data ?? []) as ClassRow[];
    },
  });

  const enrollmentsQuery = useQuery({
    queryKey: ["enrollments", activeYear?.id ?? "none"],
    enabled: isAllowed && Boolean(activeYear),
    queryFn: async () => {
      if (!activeYear?.id) return [];
      const { data, error } = await getSupabase()
        .from("student_enrollments")
        .select("student_id,class_id,is_active,effective_from")
        .eq("academic_year_id", activeYear?.id ?? "")
        .order("effective_from", { ascending: false });
      if (error) throw error;
      return (data ?? []) as EnrollmentRow[];
    },
  });

  const staffQuery = useQuery({
    queryKey: ["staff", "wali_kelas"],
    enabled: isAllowed,
    queryFn: async () => {
      const { data, error } = await getSupabase().rpc("rpc_list_staff", {
        p_roles: ["wali_kelas"],
      });
      if (error) throw error;
      const payload = data as {
        success?: boolean;
        data?: { staff?: StaffRow[] };
        message?: string;
      } | null;
      if (!payload || payload.success !== true) {
        throw new Error(payload?.message ?? "Daftar wali kelas gagal dimuat.");
      }
      return payload.data?.staff ?? [];
    },
  });

  const studentsQuery = useQuery({
    queryKey: [
      "students",
      activeYear?.id ?? "none",
      filters.search,
      filters.classId ?? "all",
      filters.page,
      filters.pageSize,
    ],
    enabled: isAllowed,
    queryFn: async () => {
      const client = getSupabase();
      const from = (filters.page - 1) * filters.pageSize;
      const to = from + filters.pageSize - 1;
      const term = escapeSearch(filters.search);

      let request = filters.classId
        ? client
            .from("students")
            .select("id,nis,nisn,full_name,gender,is_active,user_id,student_enrollments!inner(class_id)", {
              count: "exact",
            })
            .eq("student_enrollments.class_id", filters.classId)
            .eq("student_enrollments.academic_year_id", activeYear?.id ?? "")
            .eq("student_enrollments.is_active", true)
        : client
            .from("students")
            .select("id,nis,nisn,full_name,gender,is_active,user_id", { count: "exact" });

      if (term.length > 0) {
        request = request.or(`full_name.ilike.%${term}%,nis.ilike.%${term}%`);
      }

      const { data, error, count } = await request
        .order("full_name")
        .range(from, to);

      if (error) throw error;
      return {
        rows: (data ?? []) as unknown as StudentRow[],
        total: count ?? 0,
      };
    },
  });

  const studentUserIds = (studentsQuery.data?.rows ?? [])
    .map((student) => student.user_id)
    .filter((id): id is string => Boolean(id));

  const accountStatusQuery = useQuery({
    queryKey: ["student-account-status", [...studentUserIds].sort().join(",")],
    enabled: isAllowed && studentUserIds.length > 0,
    queryFn: async () => {
      const { data, error } = await getSupabase()
        .from("profiles")
        .select("id,is_active")
        .in("id", studentUserIds);
      if (error) throw error;
      return (data ?? []) as Array<{ id: string; is_active: boolean }>;
    },
  });

  const classStudentCounts = new Map<string, number>();
  const enrolledStudentIds = new Set<string>();
  const displayEnrollmentByStudent = new Map<string, string>();

  for (const enrollment of enrollmentsQuery.data ?? []) {
    if (!displayEnrollmentByStudent.has(enrollment.student_id) || enrollment.is_active) {
      displayEnrollmentByStudent.set(enrollment.student_id, enrollment.class_id);
    }
    if (!enrollment.is_active) continue;
    enrolledStudentIds.add(enrollment.student_id);
    classStudentCounts.set(
      enrollment.class_id,
      (classStudentCounts.get(enrollment.class_id) ?? 0) + 1,
    );
  }

  const accountActiveByUser = new Map<string, boolean>();
  for (const profile of accountStatusQuery.data ?? []) {
    accountActiveByUser.set(profile.id, profile.is_active);
  }

  return {
    role: roleQuery.data ?? null,
    isAllowed,
    roleLoading: roleQuery.isLoading,
    roleError: roleQuery.error,
    activeYear,
    years: yearsQuery.data ?? [],
    yearsLoading: yearsQuery.isLoading,
    yearsError: yearsQuery.error,
    classes: classesQuery.data ?? [],
    classesLoading: classesQuery.isLoading,
    classesError: classesQuery.error,
    enrollments: enrollmentsQuery.data ?? [],
    staff: staffQuery.data ?? [],
    students: studentsQuery.data?.rows ?? [],
    studentsTotal: studentsQuery.data?.total ?? 0,
    studentsLoading: studentsQuery.isLoading,
    studentsError: studentsQuery.error,
    classStudentCounts,
    studentCount: enrolledStudentIds.size,
    enrollmentByStudent: displayEnrollmentByStudent,
    accountActiveByUser,
    refetchYears: yearsQuery.refetch,
    refetchClasses: classesQuery.refetch,
    refetchStudents: studentsQuery.refetch,
    refetchStaff: staffQuery.refetch,
  };
}
