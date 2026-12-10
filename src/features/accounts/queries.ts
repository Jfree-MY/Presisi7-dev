import { useQuery } from "@tanstack/react-query";
import { getSupabase } from "../../lib/supabase";
import { unwrapRpc } from "../../lib/rpc";

export type MasterRole = "admin" | "petugas_tu" | "wali_kelas";

export const masterRoleLabels: Record<MasterRole, string> = {
  admin: "Admin",
  petugas_tu: "Staff TU",
  wali_kelas: "Guru / Wali Kelas",
};

export const masterRoleDescriptions: Record<MasterRole, string> = {
  admin: "Operator penuh: data master, akun, jadwal, kalender, QR, perangkat, laporan, dan review pengajuan.",
  petugas_tu: "Memantau kehadiran, mencetak laporan, dan menyetujui atau menolak pengajuan izin/sakit.",
  wali_kelas: "Memantau kehadiran dan mencetak laporan untuk kelas binaannya.",
};

export type MasterAccount = {
  id: string;
  full_name: string;
  role: MasterRole;
  is_active: boolean;
  email: string | null;
  homeroom_class_count: number;
};

export type StudentAccount = {
  id: string;
  nis: string;
  full_name: string;
  gender: string | null;
  is_active: boolean;
  user_id: string | null;
  has_account: boolean;
  account_active: boolean | null;
  class_name: string | null;
};

type StudentAccountFilters = {
  search: string;
  classId: string;
  page: number;
  pageSize: number;
};

export function useAccountClasses(enabled: boolean) {
  return useQuery({
    queryKey: ["account-classes"],
    enabled,
    queryFn: async () => {
      const { data, error } = await getSupabase()
        .from("classes")
        .select("id,name,academic_years!inner(is_active)")
        .eq("academic_years.is_active", true)
        .order("name");
      if (error) throw error;
      return (data ?? []) as Array<{ id: string; name: string }>;
    },
  });
}

export function useAccountRole() {
  return useQuery({
    queryKey: ["my-role"],
    queryFn: async () => {
      const { data, error } = await getSupabase().rpc("get_my_role");
      if (error) throw error;
      return (data ?? null) as string | null;
    },
  });
}

export function useMasterAccounts(enabled: boolean) {
  return useQuery({
    queryKey: ["staff", "master-accounts"],
    enabled,
    queryFn: async () => {
      const { data, error } = await getSupabase().rpc("rpc_list_master_accounts", {
        p_search: "",
      });
      if (error) throw error;
      const payload = unwrapRpc<{ staff?: MasterAccount[] }>(data);
      return payload.staff ?? [];
    },
  });
}

export function useStudentAccounts(enabled: boolean, filters: StudentAccountFilters) {
  return useQuery({
    queryKey: ["student-accounts", filters.search, filters.classId, filters.page, filters.pageSize],
    enabled,
    queryFn: async () => {
      const { data, error } = await getSupabase().rpc("rpc_list_student_accounts", {
        p_search: filters.search.trim(),
        ...(filters.classId ? { p_class_id: filters.classId } : {}),
        p_page: filters.page,
        p_page_size: filters.pageSize,
      });
      if (error) throw error;
      return unwrapRpc<{ rows?: StudentAccount[]; total?: number }>(data);
    },
  });
}
