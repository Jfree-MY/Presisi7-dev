import { useEffect } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import type { Database } from "../../lib/database.types";
import { getSupabase } from "../../lib/supabase";
import { unwrapRpc } from "../../lib/rpc";

export type NotificationRow = Database["public"]["Tables"]["notifications"]["Row"];

export function useNotifications(enabled: boolean) {
  return useQuery({
    queryKey: ["notifications"],
    enabled,
    queryFn: async (): Promise<NotificationRow[]> => {
      const { data, error } = await getSupabase()
        .from("notifications")
        .select("*")
        .order("created_at", { ascending: false })
        .limit(50);
      if (error) throw error;
      return data ?? [];
    },
  });
}

export function useUnreadNotificationCount(enabled: boolean) {
  return useQuery({
    queryKey: ["notifications-unread"],
    enabled,
    queryFn: async (): Promise<number> => {
      const { count, error } = await getSupabase()
        .from("notifications")
        .select("id", { count: "exact", head: true })
        .eq("is_read", false);
      if (error) throw error;
      return count ?? 0;
    },
  });
}

export async function markNotificationRead(notificationId: string): Promise<void> {
  const { data, error } = await getSupabase().rpc("rpc_mark_notification_read", {
    p_notification_id: notificationId,
  });
  if (error) throw error;
  unwrapRpc<{ id: string; is_read: boolean }>(data);
}

export async function markAllNotificationsRead(): Promise<number> {
  const { data, error } = await getSupabase().rpc("rpc_mark_all_notifications_read");
  if (error) throw error;
  const result = unwrapRpc<{ updated_count: number }>(data);
  return result.updated_count;
}

export function useNotificationRealtime(userId: string | undefined) {
  const queryClient = useQueryClient();

  useEffect(() => {
    if (!userId) return;
    const client = getSupabase();
    const channel = client
      .channel(`notifications:${userId}`)
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "notifications",
          filter: `recipient_id=eq.${userId}`,
        },
        () => {
          void queryClient.invalidateQueries({ queryKey: ["notifications"] });
          void queryClient.invalidateQueries({ queryKey: ["notifications-unread"] });
        },
      )
      .subscribe();

    return () => {
      void client.removeChannel(channel);
    };
  }, [userId, queryClient]);
}
