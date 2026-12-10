import { useQuery } from "@tanstack/react-query";
import { getSupabase } from "./supabase";

export function useSchoolFormula(enabled: boolean) {
  return useQuery({
    queryKey: ["school-settings-formula"],
    enabled,
    queryFn: async () => {
      const { data, error } = await getSupabase()
        .from("school_settings")
        .select("attendance_formula")
        .eq("id", 1)
        .single();
      if (error) throw error;
      return (data?.attendance_formula ?? "hadir_plus_terlambat") as string;
    },
  });
}
