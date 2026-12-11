import { describe, expect, it } from "vitest";
import { normalizeScannedToken } from "./token";

const TOKEN = "a".repeat(64);

describe("normalizeScannedToken", () => {
  it("accepts a plain 64-character hex token", () => {
    expect(normalizeScannedToken(TOKEN)).toBe(TOKEN);
  });

  it("trims whitespace and lowercases the token", () => {
    expect(normalizeScannedToken(`  ${"A".repeat(64)}\n`)).toBe(TOKEN);
  });

  it("extracts a token from a scanner prefix or URL", () => {
    expect(normalizeScannedToken(`prefix:${TOKEN}:suffix`)).toBe(TOKEN);
    expect(normalizeScannedToken(`https://presisi7.test/scan?token=${TOKEN}`)).toBe(TOKEN);
  });

  it("rejects empty or non-token input", () => {
    expect(normalizeScannedToken("")).toBeNull();
    expect(normalizeScannedToken("   ")).toBeNull();
    expect(normalizeScannedToken("abc123")).toBeNull();
    expect(normalizeScannedToken("z".repeat(64))).toBeNull();
  });
});
