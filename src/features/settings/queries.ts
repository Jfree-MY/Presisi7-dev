import { useQuery } from "@tanstack/react-query";
import { getSupabase } from "../../lib/supabase";

export type SchoolSettings = {
  id: number;
  school_name: string;
  school_level: string;
  school_address: string | null;
  logo_url: string | null;
  theme_color: string;
  default_alpa_cutoff_time: string;
  late_arrival_request_cutoff: string;
  require_checkout_scan: boolean;
  allow_student_leave_request: boolean;
  attendance_formula: string;
  policy_version: number;
  report_place: string | null;
  tu_officer_name: string | null;
  tu_officer_nip: string | null;
  student_affairs_name: string | null;
  student_affairs_nip: string | null;
  principal_name: string | null;
  principal_nip: string | null;
  updated_at: string;
};

export function useSchoolSettings(enabled: boolean) {
  return useQuery({
    queryKey: ["school-settings"],
    enabled,
    queryFn: async (): Promise<SchoolSettings> => {
      const { data, error } = await getSupabase()
        .from("school_settings")
        .select(
          "id,school_name,school_level,school_address,logo_url,theme_color,default_alpa_cutoff_time,late_arrival_request_cutoff,require_checkout_scan,allow_student_leave_request,attendance_formula,policy_version,report_place,tu_officer_name,tu_officer_nip,student_affairs_name,student_affairs_nip,principal_name,principal_nip,updated_at",
        )
        .eq("id", 1)
        .single();
      if (error) throw error;
      return data as SchoolSettings;
    },
  });
}
