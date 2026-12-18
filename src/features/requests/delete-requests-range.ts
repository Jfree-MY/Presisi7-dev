import { z } from "zod";

export const DELETE_REQUESTS_PHRASE = "HAPUS DATA PENGAJUAN";

export type LeaveRequestDeleteImpact = {
  start_date: string;
  end_date: string;
  status?: string;
  request_type?: string;
  class_id?: string | null;
  requests: number;
  attachments: number;
  students: number;
  pending: number;
  by_type: Record<string, number>;
  by_status: Record<string, number>;
};

export type LeaveRequestDeleteResult = LeaveRequestDeleteImpact & {
  attendance_detached: number;
  attachment_paths?: string[];
  replayed?: boolean;
  attachment_cleanup_failed?: boolean;
};

export const deleteRequestsFormSchema = z.object({
  reason: z
    .string()
    .trim()
    .min(5, "Alasan minimal 5 karakter.")
    .max(300, "Alasan maksimal 300 karakter."),
  confirmation: z
    .string()
    .trim()
    .refine(
      (value) => value.toUpperCase() === DELETE_REQUESTS_PHRASE,
      `Ketik ${DELETE_REQUESTS_PHRASE} persis seperti contoh.`,
    ),
});

export type DeleteRequestsFormValues = z.infer<typeof deleteRequestsFormSchema>;
