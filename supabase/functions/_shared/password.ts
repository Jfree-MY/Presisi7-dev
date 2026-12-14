export const MIN_PASSWORD_LENGTH = 8;
export const MAX_PASSWORD_LENGTH = 72;

export type PasswordContext = {
  nis?: string | null;
  fullName?: string | null;
  email?: string | null;
};

/**
 * Only the length limits remain. Common passwords, NIS fragments, email
 * fragments, and names are allowed by application policy.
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
