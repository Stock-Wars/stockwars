'use client';

import { useNotificationsLive } from '@/hooks/use-notifications';
import { useAuthedApi } from '@/lib/use-authed-api';
import { useAuth } from '@clerk/nextjs';
import type { NotificationDTO } from '@stockwars/api-client';
import { type ReactNode, createContext, useCallback, useContext, useEffect, useState } from 'react';

const PAGE_SIZE = 20;

export type NotificationsContextValue = {
  items: NotificationDTO[];
  unreadCount: number;
  loading: boolean;
  markAllRead: () => Promise<void>;
  deleteOne: (id: string) => Promise<void>;
  clearAll: () => Promise<void>;
};

const NotificationsContext = createContext<NotificationsContextValue | null>(null);

/**
 * Single source of truth for the user's notifications. Mounted once
 * by the (app) shell — both the desktop sidebar bell and the mobile
 * bottom-bar bell consume from this context, so when one of them
 * marks-read the other immediately reflects the new state.
 *
 * Before this existed each `<NotificationBell />` instance kept its
 * own `items` / `unreadCount` state. Mark-read on the mobile bell
 * left the desktop bell with a stale unread count, which re-popped
 * when the user resized back to desktop.
 */
export function NotificationsProvider({ children }: { children: ReactNode }) {
  const api = useAuthedApi();
  const { isLoaded, isSignedIn } = useAuth();

  const [items, setItems] = useState<NotificationDTO[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [loading, setLoading] = useState(false);

  // Initial fetch — runs once after the user is signed in. Silent on
  // failure: the bell still renders, just with empty defaults.
  useEffect(() => {
    if (!isLoaded || !isSignedIn) {
      setItems([]);
      setUnreadCount(0);
      return;
    }
    let cancelled = false;
    void (async () => {
      try {
        const res = await api.listNotifications({ limit: PAGE_SIZE });
        if (cancelled) return;
        setItems(res.notifications);
        setUnreadCount(res.unreadCount);
      } catch {
        // Silent — leave defaults so the bell still renders.
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [api, isLoaded, isSignedIn]);

  // Live updates — the /notifications socket pushes new rows. We
  // dedupe by id (the user who triggered the event also gets the
  // broadcast and may already have a copy) and only bump the unread
  // count when the row arrives unread.
  useNotificationsLive(
    useCallback((n: NotificationDTO) => {
      setItems((prev) => {
        if (prev.some((p) => p.id === n.id)) {
          return prev.map((p) => (p.id === n.id ? n : p));
        }
        return [n, ...prev].slice(0, PAGE_SIZE);
      });
      if (n.readAt === null) setUnreadCount((c) => c + 1);
    }, []),
  );

  const markAllRead = useCallback(async () => {
    setLoading(true);
    try {
      await api.markNotificationsRead('all');
      setUnreadCount(0);
      setItems((prev) =>
        prev.map((n) => (n.readAt === null ? { ...n, readAt: new Date().toISOString() } : n)),
      );
    } catch {
      // Silent — next open or window focus will retry implicitly via
      // a fresh fetch when the user re-authenticates.
    } finally {
      setLoading(false);
    }
  }, [api]);

  /**
   * Optimistic single-row delete. Snapshot before the server call so
   * a failure can roll back without a refetch. The unread badge only
   * decrements when the deleted row was actually unread.
   */
  const deleteOne = useCallback(
    async (id: string) => {
      let removedWasUnread = false;
      let prevItems: NotificationDTO[] = [];
      setItems((curr) => {
        prevItems = curr;
        const removed = curr.find((n) => n.id === id);
        if (removed && removed.readAt === null) removedWasUnread = true;
        return curr.filter((n) => n.id !== id);
      });
      if (removedWasUnread) setUnreadCount((c) => Math.max(0, c - 1));
      try {
        await api.deleteNotification(id);
      } catch {
        setItems(prevItems);
        if (removedWasUnread) setUnreadCount((c) => c + 1);
      }
    },
    [api],
  );

  /** Optimistic clear-all. Same snapshot/rollback pattern. */
  const clearAll = useCallback(async () => {
    let prevItems: NotificationDTO[] = [];
    let prevUnread = 0;
    setItems((curr) => {
      prevItems = curr;
      return [];
    });
    setUnreadCount((curr) => {
      prevUnread = curr;
      return 0;
    });
    if (prevItems.length === 0) return;
    setLoading(true);
    try {
      await api.clearAllNotifications();
    } catch {
      setItems(prevItems);
      setUnreadCount(prevUnread);
    } finally {
      setLoading(false);
    }
  }, [api]);

  const value: NotificationsContextValue = {
    items,
    unreadCount,
    loading,
    markAllRead,
    deleteOne,
    clearAll,
  };
  return <NotificationsContext.Provider value={value}>{children}</NotificationsContext.Provider>;
}

export function useNotifications(): NotificationsContextValue {
  const ctx = useContext(NotificationsContext);
  if (!ctx) {
    throw new Error('useNotifications must be used inside <NotificationsProvider />');
  }
  return ctx;
}
