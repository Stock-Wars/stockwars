'use client';

import { useNotificationsLive } from '@/hooks/use-notifications';
import { useAuthedApi } from '@/lib/use-authed-api';
import { useAuth } from '@clerk/nextjs';
import type { NotificationDTO, NotificationKind } from '@stockwars/api-client';
import { Bell, X } from 'lucide-react';
import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';

const PAGE_SIZE = 20;
const AUTO_MARK_READ_DELAY_MS = 1500;

/**
 * Context so the row-level × button can fire a delete without
 * prop-drilling the handler through Section. Tiny scope (the bell
 * dropdown) so a real context is the right shape rather than a
 * lifted handler.
 */
const NotificationDeleteContext = createContext<((id: string) => void) | null>(null);

/**
 * Bell icon + dropdown for the global header. Mounts only when the
 * user is signed in. Live updates via the /notifications socket
 * namespace; auto-mark-read on dropdown open after a 1.5s delay so
 * users see the new state visually before it disappears.
 */
export function NotificationBell() {
  const api = useAuthedApi();
  const { isLoaded, isSignedIn } = useAuth();

  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<NotificationDTO[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [loading, setLoading] = useState(false);
  const dropdownRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);

  // Initial unread count fetch on mount.
  useEffect(() => {
    if (!isLoaded || !isSignedIn) return;
    let cancelled = false;
    (async () => {
      try {
        const res = await api.listNotifications({ limit: PAGE_SIZE });
        if (cancelled) return;
        setItems(res.notifications);
        setUnreadCount(res.unreadCount);
      } catch {
        // Silent: leave defaults so the bell still renders.
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [api, isLoaded, isSignedIn]);

  // Live updates: prepend + bump unread count.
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

  // Auto-mark-read on dropdown open after a short delay.
  useEffect(() => {
    if (!open || unreadCount === 0) return;
    const id = window.setTimeout(async () => {
      try {
        await api.markNotificationsRead('all');
        setUnreadCount(0);
        setItems((prev) =>
          prev.map((n) => (n.readAt === null ? { ...n, readAt: new Date().toISOString() } : n)),
        );
      } catch {
        // Silent: next open will retry.
      }
    }, AUTO_MARK_READ_DELAY_MS);
    return () => window.clearTimeout(id);
  }, [api, open, unreadCount]);

  // Close on outside click + Escape.
  useEffect(() => {
    if (!open) return;
    const onClick = (e: MouseEvent) => {
      const target = e.target as Node;
      if (dropdownRef.current?.contains(target) || triggerRef.current?.contains(target)) return;
      setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onClick);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onClick);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const markAllReadNow = async () => {
    try {
      setLoading(true);
      await api.markNotificationsRead('all');
      setUnreadCount(0);
      setItems((prev) =>
        prev.map((n) => (n.readAt === null ? { ...n, readAt: new Date().toISOString() } : n)),
      );
    } finally {
      setLoading(false);
    }
  };

  /**
   * Optimistic single-row delete. Snapshot the prior state so a
   * server failure can roll back without a refetch. Unread badge
   * decrements only if the deleted row was actually unread.
   */
  const deleteOne = useCallback(
    async (id: string) => {
      const prevItems = items;
      const removed = items.find((n) => n.id === id);
      setItems((curr) => curr.filter((n) => n.id !== id));
      if (removed && removed.readAt === null) setUnreadCount((c) => Math.max(0, c - 1));
      try {
        await api.deleteNotification(id);
      } catch {
        setItems(prevItems);
        if (removed && removed.readAt === null) setUnreadCount((c) => c + 1);
      }
    },
    [api, items],
  );

  /** Optimistic clear-all. Same snapshot/rollback pattern. */
  const clearAll = useCallback(async () => {
    if (items.length === 0) return;
    const prevItems = items;
    const prevUnread = unreadCount;
    setItems([]);
    setUnreadCount(0);
    try {
      setLoading(true);
      await api.clearAllNotifications();
    } catch {
      setItems(prevItems);
      setUnreadCount(prevUnread);
    } finally {
      setLoading(false);
    }
  }, [api, items, unreadCount]);

  if (!isLoaded || !isSignedIn) return null;

  const unread = items.filter((n) => n.readAt === null);
  const earlier = items.filter((n) => n.readAt !== null);
  const badgeText = unreadCount > 9 ? '9+' : String(unreadCount);

  return (
    <div className="relative">
      <button
        ref={triggerRef}
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-label={`Notifications${unreadCount > 0 ? ` (${unreadCount} unread)` : ''}`}
        className="relative inline-flex h-9 w-9 items-center justify-center rounded-full text-brand-textSecondary hover:bg-brand-surfaceElev hover:text-brand-textPrimary"
      >
        <Bell size={18} />
        {unreadCount > 0 ? (
          <span className="absolute -top-0.5 -right-0.5 inline-flex h-4 min-w-[16px] items-center justify-center rounded-full bg-brand-lime px-1 font-mono text-[9px] font-bold text-brand-midnight">
            {badgeText}
          </span>
        ) : null}
      </button>
      {open ? (
        <div
          ref={dropdownRef}
          className="absolute right-0 top-11 z-30 w-[360px] max-w-[calc(100vw-1rem)] rounded-lg border border-border bg-brand-surfaceElev shadow-xl"
        >
          <div className="flex items-center justify-between gap-3 border-b border-border px-3 py-2">
            <h3 className="font-display text-sm text-brand-textPrimary">Notifications</h3>
            <div className="flex items-center gap-3">
              {unreadCount > 0 ? (
                <button
                  type="button"
                  onClick={markAllReadNow}
                  disabled={loading}
                  className="font-mono text-[10px] uppercase tracking-wider text-brand-textSecondary hover:text-brand-lime disabled:opacity-50"
                >
                  Mark all read
                </button>
              ) : null}
              {items.length > 0 ? (
                <button
                  type="button"
                  onClick={clearAll}
                  disabled={loading}
                  className="font-mono text-[10px] uppercase tracking-wider text-brand-textSecondary hover:text-brand-down disabled:opacity-50"
                >
                  Clear all
                </button>
              ) : null}
            </div>
          </div>
          <NotificationDeleteContext.Provider value={deleteOne}>
            <div className="max-h-[480px] overflow-y-auto stockwars-scroll">
              {items.length === 0 ? (
                // TODO: empty state illustration
                <p className="px-4 py-8 text-center text-sm text-brand-textSecondary">
                  No notifications yet
                </p>
              ) : (
                <>
                  {unread.length > 0 ? <Section title="New" rows={unread} /> : null}
                  {earlier.length > 0 ? <Section title="Earlier" rows={earlier} dimmed /> : null}
                </>
              )}
            </div>
          </NotificationDeleteContext.Provider>
        </div>
      ) : null}
    </div>
  );
}

function Section({
  title,
  rows,
  dimmed,
}: {
  title: string;
  rows: NotificationDTO[];
  dimmed?: boolean;
}) {
  return (
    <div>
      <h4 className="px-3 py-1.5 font-mono text-[10px] uppercase tracking-wider text-brand-textSecondary">
        {title}
      </h4>
      <ul>
        {rows.map((n) => (
          <NotificationRow key={n.id} notification={n} dimmed={dimmed} />
        ))}
      </ul>
    </div>
  );
}

function NotificationRow({
  notification,
  dimmed,
}: {
  notification: NotificationDTO;
  dimmed?: boolean;
}) {
  // Leaderboard-rank notifications don't link to a stock and don't
  // need a click target — fall back to a plain div so the × button
  // doesn't end up nested inside an anchor (invalid HTML).
  const href = notification.stockTicker
    ? `/s/${encodeURIComponent(notification.stockTicker)}`
    : null;
  const onDelete = useContext(NotificationDeleteContext);
  return (
    <li className="group relative border-b border-border/40">
      {href ? (
        <a
          href={href}
          className={`block px-3 py-2 pr-9 text-sm hover:bg-brand-surface ${
            dimmed ? 'opacity-70' : ''
          }`}
        >
          <RowBody notification={notification} />
        </a>
      ) : (
        <div className={`block px-3 py-2 pr-9 text-sm ${dimmed ? 'opacity-70' : ''}`}>
          <RowBody notification={notification} />
        </div>
      )}
      {onDelete ? (
        <button
          type="button"
          onClick={(e) => {
            e.preventDefault();
            e.stopPropagation();
            onDelete(notification.id);
          }}
          aria-label="Delete notification"
          className="absolute right-1.5 top-1.5 inline-flex h-6 w-6 items-center justify-center rounded-full text-brand-textSecondary opacity-0 transition-opacity hover:bg-brand-surface hover:text-brand-down focus:opacity-100 group-hover:opacity-100"
        >
          <X size={12} strokeWidth={2.25} />
        </button>
      ) : null}
    </li>
  );
}

function RowBody({ notification }: { notification: NotificationDTO }) {
  return (
    <>
      <p className="text-brand-textPrimary">{describe(notification)}</p>
      {notification.preview ? (
        <p className="mt-0.5 line-clamp-1 font-body text-xs text-brand-textSecondary">
          “{notification.preview}”
        </p>
      ) : null}
      <p className="mt-1 font-mono text-[10px] uppercase tracking-wider text-brand-textSecondary">
        {formatRelative(notification.createdAt)}
      </p>
    </>
  );
}

function describe(n: NotificationDTO): string {
  const actor = n.actorName ?? 'someone';
  const ticker = n.stockTicker ? `$${n.stockTicker}` : 'a stock you follow';
  const kind: NotificationKind = n.kind;
  switch (kind) {
    case 'COMMENT_ON_HELD_STOCK':
      return `@${actor} commented on ${ticker}`;
    case 'REPLY_TO_YOUR_COMMENT':
      return `@${actor} replied to your comment on ${ticker}`;
    case 'REACTION_ON_YOUR_COMMENT':
      return `@${actor} reacted to your comment on ${ticker}`;
    case 'BUY_ON_YOUR_STOCK':
      return `@${actor} bought ${ticker}`;
    case 'SELL_ON_YOUR_STOCK':
      return `@${actor} sold ${ticker}`;
    // Server-side composes a clean preview ("You're #3 on the
    // traders board this week.") so we just surface it. Falling
    // back to a generic line if the preview is missing lets us
    // change phrasing without a coordinated migration.
    case 'LEADERBOARD_RANK_TRADER':
      return n.preview ?? "You're on the traders leaderboard.";
    case 'LEADERBOARD_RANK_CREATOR':
      return n.preview ?? "You're on the creators leaderboard.";
    case 'LEADERBOARD_RANK_STOCK':
      return n.preview ?? `${ticker} is on the stocks leaderboard.`;
    case 'LIKE_ON_YOUR_STOCK':
      return n.preview ?? `@${actor} liked ${ticker}`;
    // Phase 5: server pre-formats the preview ("@friend joined using
    // your link — you both got +$5,000"). Generic fallback covers a
    // legacy row whose preview was somehow lost.
    case 'REFERRAL_PAID':
      return n.preview ?? `@${actor} joined using your referral link`;
  }
}

function formatRelative(iso: string): string {
  const t = new Date(iso).getTime();
  const diffSec = Math.max(0, Math.floor((Date.now() - t) / 1000));
  if (diffSec < 60) return `${diffSec}s ago`;
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
  if (diffSec < 86_400) return `${Math.floor(diffSec / 3600)}h ago`;
  if (diffSec < 7 * 86_400) return `${Math.floor(diffSec / 86_400)}d ago`;
  return new Date(iso).toLocaleDateString();
}
