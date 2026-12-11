import { beforeAll, describe, expect, it, vi } from "vitest";
import { webcrypto } from "node:crypto";
import {
  MIN_PASSWORD_LENGTH,
  checkPasswordBreach,
  evaluatePassword,
  hibpSuffixBreached,
  passwordPolicyError,
  sha1Hex,
} from "./password-policy";

beforeAll(() => {
  if (!globalThis.crypto?.subtle) {
    Object.defineProperty(globalThis, "crypto", {
      value: webcrypto,
      configurable: true,
    });
  }
});

describe("passwordPolicyError", () => {
  it("rejects passwords below the minimum length", () => {
    expect(passwordPolicyError("a".repeat(MIN_PASSWORD_LENGTH - 1))).toBe(
      `Kata sandi minimal ${MIN_PASSWORD_LENGTH} karakter.`,
    );
  });

  it("accepts a strong unrelated password", () => {
    expect(passwordPolicyError("Rahasia-Kuat-92", { fullName: "Budi Santoso" })).toBeNull();
  });

  it("rejects common passwords case-insensitively", () => {
    expect(passwordPolicyError("Password123")).toMatch(/terlalu umum/);
  });

  it("rejects passwords containing the NIS", () => {
    expect(passwordPolicyError("Nis2024001!", { nis: "2024001" })).toMatch(/NIS/);
  });

  it("rejects passwords containing a name token", () => {
    expect(passwordPolicyError("Budi-Kuat-92", { fullName: "Budi Santoso" })).toMatch(/nama/);
  });

  it("rejects passwords containing the email local part", () => {
    expect(passwordPolicyError("jefri-rahasia-92", { email: "jefri@presisi7.test" })).toMatch(
      /email/,
    );
  });

  it("does not treat the internal student alias as an email hint", () => {
    expect(
      passwordPolicyError("Rahasia-Kuat-92", {
        email: "s-abcdef0123456789@auth.presisi7.invalid",
      }),
    ).toBeNull();
  });
});

describe("sha1Hex", () => {
  it("hashes a known value in uppercase hex", async () => {
    expect(await sha1Hex("password")).toBe(
      "5BAA61E4C9B93F3F0682250B6CF8331B7EE68FD8",
    );
  });
});

describe("hibpSuffixBreached", () => {
  it("detects a matching suffix with a positive count", () => {
    const body = "0018A45C4D1DEF81644B54AB7F969B88D65:1\r\n1E4C9B93F3F0682250B6CF8331B7EE68FD8:42";
    expect(hibpSuffixBreached(body, "1E4C9B93F3F0682250B6CF8331B7EE68FD8")).toBe(true);
  });

  it("ignores padded entries with zero count", () => {
    const body = "ABCDEF0123456789ABCDEF0123456789ABC:0";
    expect(hibpSuffixBreached(body, "ABCDEF0123456789ABCDEF0123456789ABC")).toBe(false);
  });
});

describe("checkPasswordBreach", () => {
  const suffix = "1E4C9B93F3F0682250B6CF8331B7EE68FD8";

  it("queries the k-anonymity range with the SHA-1 prefix", async () => {
    const fetchMock = vi.fn(async () => ({
      ok: true,
      status: 200,
      text: async () => `${suffix}:7`,
    }));

    const result = await checkPasswordBreach("password", { fetch: fetchMock });

    expect(fetchMock).toHaveBeenCalledWith(
      "https://api.pwnedpasswords.com/range/5BAA6",
      expect.objectContaining({ headers: { "Add-Padding": "true" } }),
    );
    expect(result).toEqual({ breached: true, unavailable: false });
  });

  it("reports unavailable instead of throwing when the network fails", async () => {
    const fetchMock = vi.fn(async () => {
      throw new Error("offline");
    });

    const result = await checkPasswordBreach("password", { fetch: fetchMock });

    expect(result).toEqual({ breached: false, unavailable: true });
  });
});

describe("evaluatePassword", () => {
  it("stops before the network call when the policy already fails", async () => {
    const fetchMock = vi.fn();
    const result = await evaluatePassword("short", {}, { fetch: fetchMock });

    expect(result.ok).toBe(false);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("allows a password when HIBP returns no match", async () => {
    const fetchMock = vi.fn(async () => ({
      ok: true,
      status: 200,
      text: async () => "",
    }));
    const result = await evaluatePassword("Rahasia-Kuat-92", {}, { fetch: fetchMock });

    expect(result).toEqual({ ok: true, breachCheckUnavailable: false });
  });
});
