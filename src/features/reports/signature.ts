export type ReportSignature = {
  place: string;
  date: string;
  tuName: string;
  tuNip: string;
  studentAffairsName: string;
  studentAffairsNip: string;
  principalName: string;
  principalNip: string;
};

export type SchoolSignatureSettings = {
  report_place: string | null;
  tu_officer_name: string | null;
  tu_officer_nip: string | null;
  student_affairs_name: string | null;
  student_affairs_nip: string | null;
  principal_name: string | null;
  principal_nip: string | null;
};

export const EMPTY_REPORT_SIGNATURE: ReportSignature = {
  place: "",
  date: "",
  tuName: "",
  tuNip: "",
  studentAffairsName: "",
  studentAffairsNip: "",
  principalName: "",
  principalNip: "",
};

export function toReportSignature(
  row: SchoolSignatureSettings | null | undefined,
): ReportSignature {
  return {
    place: row?.report_place?.trim() ?? "",
    date: "",
    tuName: row?.tu_officer_name?.trim() ?? "",
    tuNip: row?.tu_officer_nip?.trim() ?? "",
    studentAffairsName: row?.student_affairs_name?.trim() ?? "",
    studentAffairsNip: row?.student_affairs_nip?.trim() ?? "",
    principalName: row?.principal_name?.trim() ?? "",
    principalNip: row?.principal_nip?.trim() ?? "",
  };
}
