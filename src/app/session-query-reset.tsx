import { useEffect, useRef } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useAuth } from "./auth-provider";

/**
 * Clears cached data whenever the signed-in account changes so a new login
 * never inherits the previous account's role, navigation, or page data.
 */
export function SessionQueryReset() {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const currentUserId = user?.id ?? null;
  const previousUserId = useRef<string | null>(currentUserId);

  useEffect(() => {
    if (previousUserId.current === currentUserId) return;
    previousUserId.current = currentUserId;
    queryClient.clear();
  }, [currentUserId, queryClient]);

  return null;
}
