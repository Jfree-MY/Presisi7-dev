import { useEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "react-router-dom";
import { Bell, CheckCheck, Inbox } from "lucide-react";
import { useAuth } from "../../app/auth-provider";
import {
  markAllNotificationsRead,
  markNotificationRead,
  useNotificationRealtime,
  useNotifications,
  useUnreadNotificationCount,
  type NotificationRow,
} from "./queries";
import { notificationTimeLabel, notificationTypeLabel } from "./format";

export function NotificationBell() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);

  useNotificationRealtime(user?.id);

  const notificationsQuery = useNotifications(Boolean(user) && open);
  const unreadQuery = useUnreadNotificationCount(Boolean(user));
  const unreadCount = unreadQuery.data ?? 0;
  const items = notificationsQuery.data ?? [];

  useEffect(() => {
    if (!open) return;
    const handlePointer = (event: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", handlePointer);
    document.addEventListener("keydown", handleKey);
    return () => {
      document.removeEventListener("mousedown", handlePointer);
      document.removeEventListener("keydown", handleKey);
    };
  }, [open]);

  const refreshCounts = () => {
    void queryClient.invalidateQueries({ queryKey: ["notifications"] });
    void queryClient.invalidateQueries({ queryKey: ["notifications-unread"] });
  };

  const handleOpen = async (item: NotificationRow) => {
    if (!item.is_read) {
      setBusyId(item.id);
      try {
        await markNotificationRead(item.id);
      } catch (error) {
        console.error("Gagal menandai notifikasi:", error);
      } finally {
        setBusyId(null);
        refreshCounts();
      }
    }
    setOpen(false);
    if (item.link) navigate(item.link);
  };

  const handleMarkAll = async () => {
    try {
      await markAllNotificationsRead();
      refreshCounts();
    } catch (error) {
      console.error("Gagal menandai semua notifikasi:", error);
    }
  };

  return (
    <div className="notification-shell" ref={containerRef}>
      <button
        type="button"
        className="icon-button notification-trigger"
        aria-label={
          unreadCount > 0
            ? `Notifikasi, ${unreadCount} belum dibaca`
            : "Notifikasi"
        }
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
      >
        <Bell size={18} aria-hidden="true" />
        {unreadCount > 0 ? (
          <span className="notification-badge" aria-hidden="true">
            {unreadCount > 9 ? "9+" : unreadCount}
          </span>
        ) : null}
      </button>

      {open ? (
        <div className="notification-panel" role="dialog" aria-label="Daftar notifikasi">
          <header className="notification-head">
            <div>
              <strong>Notifikasi</strong>
              <span>{unreadCount > 0 ? `${unreadCount} belum dibaca` : "Semua sudah dibaca"}</span>
            </div>
            <button
              type="button"
              className="notification-mark-all"
              onClick={() => void handleMarkAll()}
              disabled={unreadCount === 0}
            >
              <CheckCheck size={14} aria-hidden="true" /> Tandai semua
            </button>
          </header>

          <div className="notification-list">
            {notificationsQuery.isLoading ? (
              <p className="notification-empty">Memuat notifikasi...</p>
            ) : notificationsQuery.isError ? (
              <p className="notification-empty">Notifikasi gagal dimuat.</p>
            ) : items.length === 0 ? (
              <div className="notification-empty">
                <Inbox size={22} aria-hidden="true" />
                <span>Belum ada notifikasi.</span>
              </div>
            ) : (
              items.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  className={item.is_read ? "notification-item" : "notification-item unread"}
                  onClick={() => void handleOpen(item)}
                  disabled={busyId === item.id}
                >
                  <span className="notification-item-head">
                    <span className="notification-type">{notificationTypeLabel(item.type)}</span>
                    <span className="notification-time">{notificationTimeLabel(item.created_at)}</span>
                  </span>
                  <strong>{item.title}</strong>
                  {item.body ? <span className="notification-body">{item.body}</span> : null}
                  {item.is_read ? null : <span className="notification-dot" aria-hidden="true" />}
                </button>
              ))
            )}
          </div>
        </div>
      ) : null}
    </div>
  );
}
