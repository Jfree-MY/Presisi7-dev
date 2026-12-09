const INTERNAL_AUTH_DOMAIN = "auth.presisi7.invalid";

/**
 * Derives the non-deliverable Supabase Auth email alias for a student NIS.
 * The same normalization + SHA-256 contract MUST be used by the admin user-provisioning Edge Function.
 * Staff identities continue to use their assigned email address.
 */
export async function deriveStudentAuthAlias(nis: string): Promise<string> {
  const normalizedNis = nis.trim().toLowerCase();
  if (normalizedNis.length === 0) throw new Error("NIS tidak boleh kosong.");

  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(normalizedNis));
  const hash = Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
  return `s-${hash}@${INTERNAL_AUTH_DOMAIN}`;
}

export async function resolveAuthEmail(identity: string): Promise<string> {
  const normalizedIdentity = identity.trim();
  if (normalizedIdentity.includes("@")) return normalizedIdentity.toLowerCase();
  return deriveStudentAuthAlias(normalizedIdentity);
}
