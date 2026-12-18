import { describe, expect, it } from "vitest";
import {
  DELETE_ATTENDANCE_PHRASE,
  deleteAttendanceFormSchema,
} from "./delete-range";

describe("deleteAttendanceFormSchema", () => {
  it("accepts a valid reason and confirmation phrase regardless of case", () => {
    const result = deleteAttendanceFormSchema.safeParse({
      reason: "Bersihkan data uji coba",
      confirmation: `  ${DELETE_ATTENDANCE_PHRASE.toLowerCase()}  `,
    });
    expect(result.success).toBe(true);
  });

  it("rejects a short reason", () => {
    const result = deleteAttendanceFormSchema.safeParse({
      reason: "abc",
      confirmation: DELETE_ATTENDANCE_PHRASE,
    });
    expect(result.success).toBe(false);
  });

  it("rejects a wrong confirmation phrase", () => {
    const result = deleteAttendanceFormSchema.safeParse({
      reason: "Bersihkan data uji coba",
      confirmation: "HAPUS SEMUA DATA",
    });
    expect(result.success).toBe(false);
  });
});
