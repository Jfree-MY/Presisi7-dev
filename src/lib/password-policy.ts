export const MIN_PASSWORD_LENGTH = 8;
export const MAX_PASSWORD_LENGTH = 72;
export const HIBP_RANGE_URL = "https://api.pwnedpasswords.com/range/";
export const HIBP_TIMEOUT_MS = 5_000;

export type PasswordContext = {
  nis?: string | null;
  fullName?: string | null;
  email?: string | null;
};

export type PasswordPolicyResult =
  | { ok: true }
  | { ok: false; message: string };

export type BreachCheckResult = {
  breached: boolean;
  unavailable: boolean;
};

type FetchLike = (
  input: string,
  init?: { headers?: Record<string, string>; signal?: AbortSignal },
) => Promise<{ ok: boolean; status: number; text: () => Promise<string> }>;

// Common passwords and school-specific guesses. Kept short on purpose: the
// HaveIBeenPwned check catches the long tail, this list gives instant feedback.
const COMMON_PASSWORDS = new Set([
  "password",
  "password1",
  "password123",
  "passw0rd",
  "p@ssw0rd",
  "12345678",
  "123456789",
  "1234567890",
  "qwerty",
  "qwerty123",
  "qwertyuiop",
  "iloveyou",
  "admin123",
  "admin1234",
  "administrator",
  "letmein",
  "welcome",
  "welcome1",
  "abc12345",
  "presisi7",
  "presisi7dev",
  "smkn7",
  "smknegeri7",
  "pandeglang",
]);

function nameTokens(fullName?: string | null): string[] {
  if (!fullName) return [];
  return fullName
    .toLowerCase()
    .split(/\s+/)
    .map((token) => token.replace(/[^a-z0-9]/g, ""))
    .filter((token) => token.length >= 4);
}

export function passwordPolicyError(
  password: string,
  context: PasswordContext = {},
): string | null {
  if (password.length < MIN_PASSWORD_LENGTH) {
    return `Kata sandi minimal ${MIN_PASSWORD_LENGTH} karakter.`;
  }
  if (password.length > MAX_PASSWORD_LENGTH) {
    return `Kata sandi maksimal ${MAX_PASSWORD_LENGTH} karakter.`;
  }

  const normalized = password.toLowerCase();
  if (COMMON_PASSWORDS.has(normalized)) {
    return "Kata sandi terlalu umum. Pilih kombinasi lain.";
  }

  const nis = context.nis?.trim().toLowerCase() ?? "";
  if (nis.length >= 4 && normalized.includes(nis)) {
    return "Kata sandi tidak boleh memakai atau memuat NIS.";
  }

  for (const token of nameTokens(context.fullName)) {
    if (normalized.includes(token)) {
      return "Kata sandi tidak boleh memuat nama Anda.";
    }
  }

  const emailLocal = context.email?.split("@")[0]?.trim().toLowerCase() ?? "";
  if (emailLocal.length >= 4 && !emailLocal.startsWith("s-")) {
    if (normalized.includes(emailLocal)) {
      return "Kata sandi tidak boleh memuat bagian email Anda.";
    }
  }

  return null;
}

export async function sha1Hex(value: string): Promise<string> {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) throw new Error("Web Crypto tidak tersedia.");
  const digest = await subtle.digest("SHA-1", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest), (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("").toUpperCase();
}

export function hibpSuffixBreached(body: string, suffix: string): boolean {
  const target = suffix.toUpperCase();
  for (const line of body.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    const parts = trimmed.split(":");
    const hash = parts[0];
    const countText = parts[1];
    if (!hash || countText === undefined) continue;
    if (hash.toUpperCase() !== target) continue;
    const count = Number.parseInt(countText, 10);
    return Number.isFinite(count) && count > 0;
  }
  return false;
}

export async function checkPasswordBreach(
  password: string,
  options: { fetch?: FetchLike; timeoutMs?: number } = {},
): Promise<BreachCheckResult> {
  const fetchImpl = options.fetch ?? (globalThis.fetch as FetchLike | undefined);
  if (!fetchImpl) return { breached: false, unavailable: true };

  let hash: string;
  try {
    hash = await sha1Hex(password);
  } catch {
    return { breached: false, unavailable: true };
  }

  const prefix = hash.slice(0, 5);
  const suffix = hash.slice(5);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), options.timeoutMs ?? HIBP_TIMEOUT_MS);

  try {
    const response = await fetchImpl(`${HIBP_RANGE_URL}${prefix}`, {
      headers: { "Add-Padding": "true" },
      signal: controller.signal,
    });
    if (!response.ok) return { breached: false, unavailable: true };
    const body = await response.text();
    return { breached: hibpSuffixBreached(body, suffix), unavailable: false };
  } catch {
    return { breached: false, unavailable: true };
  } finally {
    clearTimeout(timer);
  }
}

export type PasswordEvaluation =
  | { ok: true; breachCheckUnavailable: boolean }
  | { ok: false; message: string };

export async function evaluatePassword(
  password: string,
  context: PasswordContext = {},
  options: { fetch?: FetchLike; timeoutMs?: number } = {},
): Promise<PasswordEvaluation> {
  const policyMessage = passwordPolicyError(password, context);
  if (policyMessage) return { ok: false, message: policyMessage };

  const breach = await checkPasswordBreach(password, options);
  if (breach.breached) {
    return {
      ok: false,
      message: "Kata sandi ini pernah muncul dalam kebocoran data. Gunakan kata sandi lain.",
    };
  }

  return { ok: true, breachCheckUnavailable: breach.unavailable };
}
