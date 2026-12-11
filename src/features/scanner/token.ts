export const TOKEN_PATTERN = /^[a-f0-9]{64}$/i;

/**
 * Hardware scanners often add prefixes/suffixes or send the token inside a
 * longer string. Extract the first 64-character hex token and normalize it.
 */
export function normalizeScannedToken(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (TOKEN_PATTERN.test(trimmed)) return trimmed.toLowerCase();
  const match = trimmed.match(/[a-f0-9]{64}/i);
  return match ? match[0].toLowerCase() : null;
}
