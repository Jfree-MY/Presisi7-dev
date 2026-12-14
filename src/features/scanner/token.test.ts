import { describe, expect, it } from "vitest";
import { normalizeScannedToken } from "./token";

const TOKEN = "a".repeat(64);
const TOKEN_ID = "9b7ea9c5-a521-4a7e-ac67-99e6b9a25ec3";

describe("normalizeScannedToken", () => {
  it("accepts a plain 64-character hex token", () => {
    expect(normalizeScannedToken(TOKEN)).toBe(TOKEN);
  });

  it("accepts a token id from the current card format", () => {
    expect(normalizeScannedToken(TOKEN_ID)).toBe(TOKEN_ID);
    expect(normalizeScannedToken(TOKEN_ID.toUpperCase())).toBe(TOKEN_ID);
  });

  it("extracts a token id from a scanner prefix or URL", () => {
    expect(normalizeScannedToken(`prefix:${TOKEN_ID}:suffix`)).toBe(TOKEN_ID);
    expect(normalizeScannedToken(`https://presisi7.test/scan?id=${TOKEN_ID}`)).toBe(TOKEN_ID);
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
