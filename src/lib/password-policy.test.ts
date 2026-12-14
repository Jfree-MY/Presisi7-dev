import { describe, expect, it } from "vitest";
import {
  MAX_PASSWORD_LENGTH,
  MIN_PASSWORD_LENGTH,
  evaluatePassword,
  passwordPolicyError,
} from "./password-policy";

describe("passwordPolicyError", () => {
  it("rejects passwords below the minimum length", () => {
    expect(passwordPolicyError("a".repeat(MIN_PASSWORD_LENGTH - 1))).toBe(
      `Kata sandi minimal ${MIN_PASSWORD_LENGTH} karakter.`,
    );
  });

  it("rejects passwords above the maximum length", () => {
    expect(passwordPolicyError("a".repeat(MAX_PASSWORD_LENGTH + 1))).toBe(
      `Kata sandi maksimal ${MAX_PASSWORD_LENGTH} karakter.`,
    );
  });

  it("accepts @dmin123", () => {
    expect(passwordPolicyError("@dmin123")).toBeNull();
  });

  it("accepts common passwords", () => {
    expect(passwordPolicyError("password123")).toBeNull();
    expect(passwordPolicyError("qwertyuiop")).toBeNull();
  });

  it("accepts passwords containing the NIS, name, or email local part", () => {
    expect(
      passwordPolicyError("Budi-2024001-jefri", {
        nis: "2024001",
        fullName: "Budi Santoso",
        email: "jefri@presisi7.test",
      }),
    ).toBeNull();
  });
});

describe("evaluatePassword", () => {
  it("rejects a password that fails the length limit", async () => {
    const result = await evaluatePassword("short");

    expect(result.ok).toBe(false);
  });

  it("accepts any password within the length limits", async () => {
    const result = await evaluatePassword("@dmin123", { fullName: "Admin", nis: "123456" });

    expect(result).toEqual({ ok: true });
  });
});
