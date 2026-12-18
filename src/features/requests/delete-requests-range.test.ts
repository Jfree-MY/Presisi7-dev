import { describe, expect, it } from "vitest";
import { DELETE_REQUESTS_PHRASE, deleteRequestsFormSchema } from "./delete-requests-range";

describe("deleteRequestsFormSchema", () => {
  it("accepts a valid reason and confirmation phrase regardless of case", () => {
    const result = deleteRequestsFormSchema.safeParse({
      reason: "Bersihkan riwayat pengajuan uji",
      confirmation: `  ${DELETE_REQUESTS_PHRASE.toLowerCase()}  `,
    });
    expect(result.success).toBe(true);
  });

  it("rejects a short reason", () => {
    const result = deleteRequestsFormSchema.safeParse({
      reason: "abc",
      confirmation: DELETE_REQUESTS_PHRASE,
    });
    expect(result.success).toBe(false);
  });

  it("rejects a wrong confirmation phrase", () => {
    const result = deleteRequestsFormSchema.safeParse({
      reason: "Bersihkan riwayat pengajuan uji",
      confirmation: "HAPUS DATA KEHADIRAN",
    });
    expect(result.success).toBe(false);
  });
});
