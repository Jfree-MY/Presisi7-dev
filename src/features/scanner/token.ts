export const TOKEN_PATTERN = /^[a-f0-9]{64}$/i;
export const TOKEN_ID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Accepts both card formats:
 * - 64 hex characters: token from cards printed before reprint support.
 * - Token ID (UUID): current card format, stable so a card can be reprinted
 *   without issuing a new token.
 *
 * Hardware scanners often add prefixes/suffixes or send the value inside a
 * longer string, so the first matching value is extracted.
 */
export function normalizeScannedToken(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (TOKEN_ID_PATTERN.test(trimmed)) return trimmed.toLowerCase();
  if (TOKEN_PATTERN.test(trimmed)) return trimmed.toLowerCase();
  const idMatch = trimmed.match(
    /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i,
  );
  if (idMatch) return idMatch[0].toLowerCase();
  const tokenMatch = trimmed.match(/[a-f0-9]{64}/i);
  return tokenMatch ? tokenMatch[0].toLowerCase() : null;
}
