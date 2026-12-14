export type SchoolBranding = {
  school_name: string;
  school_level: string;
  school_address: string | null;
  logo_url: string | null;
  theme_color: string;
};

export const FALLBACK_BRANDING: SchoolBranding = {
  school_name: "Presisi7",
  school_level: "SMA",
  school_address: null,
  logo_url: null,
  theme_color: "#0F766E",
};

export const THEME_PRESETS = [
  { label: "Teal", value: "#0F766E" },
  { label: "Biru", value: "#1D4ED8" },
  { label: "Hijau", value: "#15803D" },
  { label: "Marun", value: "#9F1239" },
  { label: "Jingga", value: "#B45309" },
  { label: "Slate", value: "#334155" },
];

export const LEVEL_LABELS: Record<string, string> = {
  SD: "SD",
  SMP: "SMP",
  SMA: "SMA",
  SMK: "SMK",
  MI: "MI",
  MTS: "MTs",
  MA: "MA",
  LAINNYA: "Sekolah",
};

const HEX_PATTERN = /^#?([0-9a-f]{6})$/i;
const CANVAS = "#F4F6F8";

export function formatLevel(level: string | null | undefined): string {
  if (!level) return "Sekolah";
  return LEVEL_LABELS[level.toUpperCase()] ?? level;
}

export function normalizeHex(value: string | null | undefined): string | null {
  if (!value) return null;
  const match = value.trim().match(HEX_PATTERN);
  return match?.[1] ? `#${match[1].toUpperCase()}` : null;
}

export function hexToRgb(hex: string): [number, number, number] {
  return channels(hex);
}

/**
 * Two-letter monogram used whenever a school has not uploaded a logo. It keeps
 * the layout honest instead of shipping another school's crest as a placeholder.
 */
export function schoolInitials(name: string | null | undefined): string {
  const words = (name ?? "")
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .split(/\s+/)
    .filter(Boolean);
  if (words.length === 0) return "P7";
  if (words.length === 1) return (words[0] ?? "").slice(0, 2).toUpperCase();
  return `${words[0]?.[0] ?? ""}${words[1]?.[0] ?? ""}`.toUpperCase();
}

function channels(hex: string): [number, number, number] {
  const value = normalizeHex(hex) ?? FALLBACK_BRANDING.theme_color;
  return [
    Number.parseInt(value.slice(1, 3), 16),
    Number.parseInt(value.slice(3, 5), 16),
    Number.parseInt(value.slice(5, 7), 16),
  ];
}

function toHex(values: number[]): string {
  return `#${values
    .map((value) => Math.round(Math.min(255, Math.max(0, value))).toString(16).padStart(2, "0"))
    .join("")}`.toUpperCase();
}

/** weight 0 returns a, weight 1 returns b. */
export function mixHex(a: string, b: string, weight: number): string {
  const from = channels(a);
  const to = channels(b);
  return toHex(from.map((value, index) => value + ((to[index] ?? value) - value) * weight));
}

export function rgba(hex: string, alpha: number): string {
  const [r, g, b] = channels(hex);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

export function relativeLuminance(hex: string): number {
  const [r, g, b] = channels(hex).map((channel) => {
    const value = channel / 255;
    return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function contrastRatio(a: string, b: string): number {
  const first = relativeLuminance(a);
  const second = relativeLuminance(b);
  const lighter = Math.max(first, second);
  const darker = Math.min(first, second);
  return (lighter + 0.05) / (darker + 0.05);
}

/**
 * Move `foreground` away from `background` until it reaches the required
 * contrast. Used so a school can pick any theme colour without breaking AA.
 */
export function ensureContrast(foreground: string, background: string, minimum: number): string {
  const backgroundIsLighter = relativeLuminance(background) > relativeLuminance(foreground);
  const target = backgroundIsLighter ? "#000000" : "#FFFFFF";
  let current = normalizeHex(foreground) ?? FALLBACK_BRANDING.theme_color;

  for (let step = 0; step <= 20; step += 1) {
    if (contrastRatio(current, background) >= minimum) return current;
    current = mixHex(current, target, 0.08);
  }
  return current;
}

export function readableOn(background: string): string {
  return contrastRatio("#FFFFFF", background) >= contrastRatio("#101828", background)
    ? "#FFFFFF"
    : "#101828";
}

export function applyBrandTheme(theme: string): void {
  const primary = normalizeHex(theme) ?? FALLBACK_BRANDING.theme_color;
  const onPrimary = readableOn(primary);
  const soft = mixHex(primary, "#FFFFFF", 0.92);
  const softStrong = mixHex(primary, "#FFFFFF", 0.85);
  const border = mixHex(primary, "#FFFFFF", 0.72);
  const ink = ensureContrast(primary, soft, 4.5);
  const focus = ensureContrast(primary, CANVAS, 3);
  const hover = mixHex(primary, "#000000", 0.12);
  const active = mixHex(primary, "#000000", 0.22);

  const root = document.documentElement;
  root.style.setProperty("--primary", primary);
  root.style.setProperty("--primary-hover", hover);
  root.style.setProperty("--primary-active", active);
  root.style.setProperty("--primary-ink", ink);
  root.style.setProperty("--primary-soft", soft);
  root.style.setProperty("--primary-soft-strong", softStrong);
  root.style.setProperty("--primary-border", border);
  root.style.setProperty("--primary-border-strong", mixHex(primary, "#FFFFFF", 0.55));
  root.style.setProperty("--primary-ring", rgba(primary, 0.18));
  root.style.setProperty("--primary-shadow", rgba(primary, 0.22));
  root.style.setProperty("--on-primary", onPrimary);
  root.style.setProperty("--focus", focus);

  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute("content", primary);
}
