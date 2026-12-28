
"use client";

import { useCallback, useEffect, useRef, useState } from "react";

type Notification = {
  id: string;
  notification_type: string;
  title: string;
  message: string | null;
  action_url: string | null;
  is_read: boolean;
  created_at: string;
};

type Props = {
  studioId: string;
};

export default function NotificationCenter({ studioId }: Props) {
  const [notifications, setNotifications] = useState<Notification[]>([]);
  const notificationsRef = useRef<Notification[]>([]);
  const [totalNotificationCount, setTotalNotificationCount] = useState(0);
  const [unreadCount, setUnreadCount] = useState(0);
  const [isOpen, setIsOpen] = useState(false);
  const [loading, setLoading] = useState(true);
  const [notificationPage, setNotificationPage] = useState(0);
  const [notificationsHaveMore, setNotificationsHaveMore] = useState(false);
  const [loadingMoreNotifications, setLoadingMoreNotifications] = useState(false);
  const [error, setError] = useState("");

  const updateNotifications = useCallback(
    (updater: Notification[] | ((current: Notification[]) => Notification[])) => {
      const next =
        typeof updater === "function"
          ? updater(notificationsRef.current)
          : updater;
      notificationsRef.current = next;
      setNotifications(next);
    },
    []
  );

  const loadNotifications = useCallback(async () => {
    try {
      const response = await fetch(
        `/api/notifications?studioId=${encodeURIComponent(studioId)}`,
        { cache: "no-store" }
      );

      const result = await response.json();

      if (!response.ok || !result.success) {
        throw new Error(result.error || "Unable to load notifications.");
      }

      const firstPage: Notification[] = Array.isArray(result.notifications)
        ? result.notifications
        : [];
      updateNotifications((current) => {
        const currentPageIds = new Set(firstPage.map((item) => item.id));
        const retainedOlder = current.filter((item) => !currentPageIds.has(item.id));
        return [...firstPage, ...retainedOlder];
      });
      const total = Number.isSafeInteger(result.total)
        ? result.total as number
        : firstPage.length;
      setTotalNotificationCount(total);
      setUnreadCount(result.unreadCount ?? 0);
      setNotificationsHaveMore(total > notificationsRef.current.length);
      setError("");
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Unable to load notifications."
      );
    } finally {
      setLoading(false);
    }
  }, [studioId, updateNotifications]);

  const loadMoreNotifications = useCallback(async () => {
    if (!notificationsHaveMore || loadingMoreNotifications) return;

    setLoadingMoreNotifications(true);
    setError("");
    try {
      const response = await fetch(
        `/api/notifications?studioId=${encodeURIComponent(studioId)}&page=${notificationPage + 1}`,
        { cache: "no-store" }
      );
      const result = await response.json();
      if (!response.ok || !result.success) {
        throw new Error(result.error || "Unable to load older notifications.");
      }

      const nextPage: Notification[] = Array.isArray(result.notifications)
        ? result.notifications
        : [];
      updateNotifications((current) => {
        const existingIds = new Set(current.map((item) => item.id));
        return [...current, ...nextPage.filter((item) => !existingIds.has(item.id))];
      });
      const total = Number.isSafeInteger(result.total)
        ? result.total as number
        : notificationsRef.current.length;
      setTotalNotificationCount(total);
      setUnreadCount(result.unreadCount ?? 0);
      setNotificationPage(Number.isSafeInteger(result.page) ? result.page : notificationPage + 1);
      setNotificationsHaveMore(total > notificationsRef.current.length);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Unable to load older notifications."
      );
    } finally {
      setLoadingMoreNotifications(false);
    }
  }, [loadingMoreNotifications, notificationPage, notificationsHaveMore, studioId, updateNotifications]);

  useEffect(() => {
    const initialLoad = window.setTimeout(() => {
      void loadNotifications();
    }, 0);

    const interval = window.setInterval(() => {
      void loadNotifications();
    }, 30000);

    return () => {
      window.clearTimeout(initialLoad);
      window.clearInterval(interval);
    };
  }, [loadNotifications]);

  async function markAsRead(notificationId: string) {
    try {
      const response = await fetch(
        `/api/notifications/${notificationId}?studioId=${encodeURIComponent(studioId)}`,
        { method: "PATCH" }
      );

      const result = await response.json();

      if (!response.ok || !result.success) {
        throw new Error(result.error || "Unable to update notification.");
      }

      updateNotifications((current) =>
        current.map((notification) =>
          notification.id === notificationId
            ? { ...notification, is_read: true }
            : notification
        )
      );

      setUnreadCount((current) => Math.max(0, current - 1));
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Update failed."
      );
    }
  }

  async function markAllAsRead() {
    try {
      const response = await fetch(
        `/api/notifications?studioId=${encodeURIComponent(studioId)}`,
        { method: "PATCH" }
      );

      const result = await response.json();

      if (!response.ok || !result.success) {
        throw new Error(result.error || "Unable to update notifications.");
      }

      updateNotifications((current) =>
        current.map((notification) => ({
          ...notification,
          is_read: true,
        }))
      );

      setUnreadCount(0);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Update failed."
      );
    }
  }

  function formatDate(value: string) {
    return new Intl.DateTimeFormat("en-IN", {
      day: "numeric",
      month: "short",
      hour: "numeric",
      minute: "2-digit",
    }).format(new Date(value));
  }

  return (
    <div className="relative">
      <button
        type="button"
        onClick={() => {
          setIsOpen((current) => !current);
          if (!isOpen) void loadNotifications();
        }}
        aria-label="Notifications"
        aria-expanded={isOpen}
        className="relative flex h-10 w-10 items-center justify-center rounded-full border border-[#E7E1D8] bg-[#F5F2EC] text-[#34483B] transition hover:bg-[#EBE6DD]"
      >
        <svg
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.6"
          className="h-5 w-5"
          aria-hidden="true"
        >
          <path
            d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <path
            d="M10 21h4"
            strokeLinecap="round"
          />
        </svg>

        {unreadCount > 0 && (
          <span className="absolute -right-1 -top-1 flex h-5 min-w-5 items-center justify-center rounded-full bg-[#34483B] px-1 text-[10px] font-semibold text-white">
            {unreadCount > 99 ? "99+" : unreadCount}
          </span>
        )}
      </button>

      {isOpen && (
        <div className="absolute right-0 top-12 z-50 w-[min(360px,calc(100vw-2rem))] overflow-hidden rounded-2xl border border-[#E7E1D8] bg-white shadow-xl">
          <div className="flex items-center justify-between border-b border-[#EEE9E1] px-5 py-4">
            <div>
              <h3 className="text-sm font-semibold text-[#252720]">
                Notifications
              </h3>
              <p className="mt-1 text-xs text-[#85847D]">
                {unreadCount} unread notifications
              </p>
            </div>

            {unreadCount > 0 && (
              <button
                type="button"
                onClick={markAllAsRead}
                className="text-xs font-medium text-[#34483B] hover:underline"
              >
                Mark all read
              </button>
            )}
          </div>

          {error && (
            <p className="px-5 py-3 text-xs text-red-600">
              {error}
            </p>
          )}

          <div className="max-h-[420px] overflow-y-auto">
            {loading ? (
              <p className="px-5 py-8 text-center text-sm text-[#85847D]">
                Loading notifications...
              </p>
            ) : notifications.length === 0 ? (
              <div className="px-5 py-10 text-center">
                <p className="text-2xl">♧</p>
                <p className="mt-3 text-sm font-medium text-[#34362F]">
                  You&apos;re all caught up
                </p>
                <p className="mt-1 text-xs text-[#85847D]">
                  New studio updates will appear here.
                </p>
              </div>
            ) : (
              notifications.map((notification) => (
                <div
                  key={notification.id}
                  className={`border-b border-[#F1EEE8] px-5 py-4 transition hover:bg-[#FAF9F6] ${
                    !notification.is_read ? "bg-[#F8F7F2]" : ""
                  }`}
                >
                  <div className="flex items-start gap-3">
                    <span
                      className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${
                        notification.is_read
                          ? "bg-transparent"
                          : "bg-[#B9A486]"
                      }`}
                    />

                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-medium text-[#292B25]">
                        {notification.title}
                      </p>

                      {notification.message && (
                        <p className="mt-1 text-xs leading-5 text-[#77766F]">
                          {notification.message}
                        </p>
                      )}

                      <p className="mt-2 text-[11px] text-[#A09D94]">
                        {formatDate(notification.created_at)}
                      </p>

                      <div className="mt-2 flex flex-wrap gap-3">
                        {!notification.is_read && (
                          <button
                            type="button"
                            onClick={() => markAsRead(notification.id)}
                            className="text-xs font-medium text-[#34483B] hover:underline"
                          >
                            Mark as read
                          </button>
                        )}

                        {notification.action_url && (
                          <a
                            href={notification.action_url}
                            onClick={() => {
                              if (!notification.is_read) {
                                void markAsRead(notification.id);
                              }
                              setIsOpen(false);
                            }}
                            className="text-xs font-medium text-[#9A8060] hover:underline"
                          >
                            View details
                          </a>
                        )}
                      </div>
                    </div>
                  </div>
                </div>
              ))
            )}
          </div>

          {notificationsHaveMore && (
            <button
              type="button"
              onClick={() => void loadMoreNotifications()}
              disabled={loadingMoreNotifications}
              className="w-full border-t border-[#EEE9E1] px-5 py-3 text-xs font-medium text-[#34483B] hover:bg-[#FAF9F6] disabled:cursor-wait disabled:opacity-60"
            >
              {loadingMoreNotifications ? "Loading older notifications..." : "Load older notifications"}
            </button>
          )}

          <div className="border-t border-[#EEE9E1] px-5 py-3">
            <p className="mb-2 text-center text-[11px] text-[#85847D]">
              Showing {notifications.length} of {totalNotificationCount} notifications
            </p>
            <button
              type="button"
              onClick={() => void loadNotifications()}
              className="w-full text-center text-xs font-medium text-[#77766F] hover:text-[#34483B]"
            >
              Refresh notifications
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
