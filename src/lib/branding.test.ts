import { describe, expect, it } from "vitest";
import {
  contrastRatio,
  ensureContrast,
  formatLevel,
  mixHex,
  normalizeHex,
  readableOn,
} from "./branding";

describe("branding", () => {
  it("normalizes six digit hex values and rejects invalid input", () => {
    expect(normalizeHex("#0f766e")).toBe("#0F766E");
    expect(normalizeHex("1d4ed8")).toBe("#1D4ED8");
    expect(normalizeHex("#12345")).toBeNull();
    expect(normalizeHex("teal")).toBeNull();
    expect(normalizeHex(null)).toBeNull();
  });

  it("mixes two colors without leaving the 0-255 range", () => {
    expect(mixHex("#000000", "#FFFFFF", 0.5)).toBe("#808080");
    expect(mixHex("#000000", "#FFFFFF", 0)).toBe("#000000");
    expect(mixHex("#000000", "#FFFFFF", 1)).toBe("#FFFFFF");
  });

  it("picks readable foreground colors for light and dark backgrounds", () => {
    expect(readableOn("#0F766E")).toBe("#FFFFFF");
    expect(readableOn("#FDE68A")).toBe("#101828");
  });

  it("raises contrast until the minimum is met", () => {
    const adjusted = ensureContrast("#0F766E", "#E7F2F0", 4.5);
    expect(contrastRatio(adjusted, "#E7F2F0")).toBeGreaterThanOrEqual(4.5);
  });

  it("formats jenjang labels in Indonesian", () => {
    expect(formatLevel("MTS")).toBe("MTs");
    expect(formatLevel("SMK")).toBe("SMK");
    expect(formatLevel(null)).toBe("Sekolah");
  });
});
