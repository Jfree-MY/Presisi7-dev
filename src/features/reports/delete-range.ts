import { z } from "zod";

export const DELETE_ATTENDANCE_PHRASE = "HAPUS DATA KEHADIRAN";

export type AttendanceDeleteImpact = {
  start_date: string;
  end_date: string;
  class_id?: string | null;
  attendance: number;
  attendance_events: number;
  students: number;
  classes: number;
  by_status: Record<string, number>;
};

export type AttendanceDeleteResult = AttendanceDeleteImpact & {
  replayed?: boolean;
};

export const deleteAttendanceFormSchema = z.object({
  reason: z
    .string()
    .trim()
    .min(5, "Alasan minimal 5 karakter.")
    .max(300, "Alasan maksimal 300 karakter."),
  confirmation: z
    .string()
    .trim()
    .refine(
      (value) => value.toUpperCase() === DELETE_ATTENDANCE_PHRASE,
      `Ketik ${DELETE_ATTENDANCE_PHRASE} persis seperti contoh.`,
    ),
});

export type DeleteAttendanceFormValues = z.infer<typeof deleteAttendanceFormSchema>;
