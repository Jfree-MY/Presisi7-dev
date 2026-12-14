import { useEffect, useRef } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useAuth } from "./auth-provider";

/**
 * Clears cached data whenever the signed-in account changes so a new login
 * never inherits the previous account's role, navigation, or page data.
 *
 * The first signed-in snapshot is a restored session, not an account change:
 * clearing there would wipe the school branding query that was already fetched
 * while the session cookie was being restored.
 */
export function SessionQueryReset() {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const currentUserId = user?.id ?? null;
  const previousUserId = useRef<string | null>(null);
  const restoredSession = useRef(false);

  useEffect(() => {
    if (currentUserId && !restoredSession.current) {
      restoredSession.current = true;
      previousUserId.current = currentUserId;
      return;
    }
    if (previousUserId.current === currentUserId) return;
    previousUserId.current = currentUserId;
    queryClient.clear();
  }, [currentUserId, queryClient]);

  return null;
}
