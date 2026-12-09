import { describe, expect, it } from "vitest";
import { deriveStudentAuthAlias, resolveAuthEmail } from "./auth-alias";

describe("student auth alias", () => {
  it("normalizes NIS consistently", async () => {
    await expect(deriveStudentAuthAlias("  S-001  ")).resolves.toBe(await deriveStudentAuthAlias("s-001"));
  });

  it("produces a non-deliverable internal alias", async () => {
    const alias = await deriveStudentAuthAlias("2026001");
    expect(alias).toMatch(/^s-[a-f0-9]{64}@auth\.presisi7\.invalid$/);
  });

  it("preserves staff email identities", async () => {
    await expect(resolveAuthEmail(" STAFF@SCHOOL.ID ")).resolves.toBe("staff@school.id");
  });

  it("rejects empty student identifiers", async () => {
    await expect(deriveStudentAuthAlias("   ")).rejects.toThrow("NIS tidak boleh kosong.");
  });
});
