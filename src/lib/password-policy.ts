export const MIN_PASSWORD_LENGTH = 8;
export const MAX_PASSWORD_LENGTH = 72;

export type PasswordContext = {
  nis?: string | null;
  fullName?: string | null;
  email?: string | null;
};

export type PasswordPolicyResult =
  | { ok: true }
  | { ok: false; message: string };

/**
 * Only the length limits remain. The owner asked to allow common passwords,
 * NIS fragments, email fragments, and the user's own name (14 Dec 2026).
 * Supabase Auth's own password policy still applies on the server.
 */
export function passwordPolicyError(
  password: string,
  _context: PasswordContext = {},
): string | null {
  if (password.length < MIN_PASSWORD_LENGTH) {
    return `Kata sandi minimal ${MIN_PASSWORD_LENGTH} karakter.`;
  }
  if (password.length > MAX_PASSWORD_LENGTH) {
    return `Kata sandi maksimal ${MAX_PASSWORD_LENGTH} karakter.`;
  }
  return null;
}

export type PasswordEvaluation =
  | { ok: true }
  | { ok: false; message: string };

export async function evaluatePassword(
  password: string,
  context: PasswordContext = {},
): Promise<PasswordEvaluation> {
  const policyMessage = passwordPolicyError(password, context);
  if (policyMessage) return { ok: false, message: policyMessage };
  return { ok: true };
}
