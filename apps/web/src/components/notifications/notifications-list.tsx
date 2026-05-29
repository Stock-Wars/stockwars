'use client';

import { useNotifications } from '@/components/notifications/NotificationsProvider';
import type { NotificationDTO, NotificationKind } from '@stockwars/api-client';
import { ArrowLeft, X } from 'lucide-react';
import { usePostHog } from 'posthog-js/react';
import { createContext, useCallback, useContext, useEffect, useState } from 'react';

const AUTO_MARK_READ_DELAY_MS = 250;

const NotificationDeleteContext = createContext<((id: string) => void) | null>(null);
const NotificationExpandContext = createContext<((id: string) => void) | null>(null);

/**
 * Self-contained notifications list. Reads from `NotificationsProvider`,
 * renders the header (Mark all read / Clear all), section groupings,
 * expanded preview state, and per-row delete affordance. Used by the
 * `/notifications` page on both desktop and mobile — the bell triggers
 * in the shell now navigate here instead of opening a popover.
 *
 * Auto-marks-read on mount (with a short delay) so the page reading
 * the user's unread queue clears the badge after they've had a moment
 * to see what was new.
 */
export function NotificationsList() {
  const posthog = usePostHog();
  const { items, unreadCount, loading, markAllRead, deleteOne, clearAll } = useNotifications();
  const [expandedId, setExpandedId] = useState<string | null>(null);

  useEffect(() => {
    if (unreadCount === 0) return;
    const id = window.setTimeout(() => {
      void markAllRead();
    }, AUTO_MARK_READ_DELAY_MS);
    return () => window.clearTimeout(id);
  }, [unreadCount, markAllRead]);

  const expandWithCapture = useCallback(
    (id: string | null) => {
      setExpandedId(id);
      if (!id) return;
      const target = items.find((n) => n.id === id);
      if (!target) return;
      posthog?.capture('notification_clicked', {
        notification_kind: target.kind,
        time_since_created_seconds: Math.max(
          0,
          Math.floor((Date.now() - new Date(target.createdAt).getTime()) / 1000),
        ),
      });
    },
    [items, posthog],
  );

  const unread = items.filter((n) => n.readAt === null);
  const earlier = items.filter((n) => n.readAt !== null);
  const expanded = expandedId ? items.find((n) => n.id === expandedId) : null;

  if (expanded) {
    return (
      <div className="overflow-hidden rounded-2xl border border-border bg-brand-surface">
        <div className="flex items-center justify-between gap-3 border-b border-border px-4 py-3">
          <button
            type="button"
            onClick={() => setExpandedId(null)}
            className="inline-flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-wider text-brand-textSecondary hover:text-brand-textPrimary"
            aria-label="Back to notifications list"
          >
            <ArrowLeft size={12} strokeWidth={2.25} />
            Back
          </button>
          <button
            type="button"
            onClick={() => {
              void deleteOne(expanded.id);
              setExpandedId(null);
            }}
            className="font-mono text-[10px] uppercase tracking-wider text-brand-textSecondary hover:text-brand-down"
          >
            Delete
          </button>
        </div>
        <div className="p-5">
          <p className="font-display text-base text-brand-textPrimary">{describe(expanded)}</p>
          {expanded.preview ? (
            <p className="mt-3 whitespace-pre-wrap break-words font-body text-sm text-brand-textSecondary">
              “{expanded.preview}”
            </p>
          ) : null}
          <p className="mt-3 font-mono text-[10px] uppercase tracking-wider text-brand-textSecondary">
            {formatRelative(expanded.createdAt)}
          </p>
          {expanded.stockTicker ? (
            <a
              href={`/s/${encodeURIComponent(expanded.stockTicker)}`}
              className="mt-4 inline-block font-mono text-[10px] uppercase tracking-wider text-brand-lime hover:underline"
            >
              View ${expanded.stockTicker} →
            </a>
          ) : null}
        </div>
      </div>
    );
  }

  // The page already shows "Notifications" in the universal top bar,
  // so the panel doesn't repeat the title — only the action buttons
  // render here, and only when there's something to act on. With an
  // empty inbox the panel is just the empty-state row, no chrome.
  const hasActions = unreadCount > 0 || items.length > 0;

  return (
    <div className="overflow-hidden rounded-2xl border border-border bg-brand-surface">
      {hasActions ? (
        <div className="flex items-center justify-end gap-3 border-b border-border px-4 py-2">
          {unreadCount > 0 ? (
            <button
              type="button"
              onClick={markAllRead}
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
      ) : null}
      <NotificationExpandContext.Provider value={expandWithCapture}>
        <NotificationDeleteContext.Provider value={deleteOne}>
          {items.length === 0 ? (
            <p className="px-4 py-16 text-center font-body text-sm text-brand-textSecondary">
              No notifications yet
            </p>
          ) : (
            <div>
              {unread.length > 0 ? <Section title="New" rows={unread} /> : null}
              {earlier.length > 0 ? <Section title="Earlier" rows={earlier} dimmed /> : null}
            </div>
          )}
        </NotificationDeleteContext.Provider>
      </NotificationExpandContext.Provider>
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
      <h3 className="px-4 py-2 font-mono text-[10px] uppercase tracking-wider text-brand-textSecondary">
        {title}
      </h3>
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
  const onDelete = useContext(NotificationDeleteContext);
  const onExpand = useContext(NotificationExpandContext);
  return (
    <li className="group relative border-b border-border/40 last:border-b-0">
      <button
        type="button"
        onClick={() => onExpand?.(notification.id)}
        className={`block w-full px-4 py-3 pr-10 text-left text-sm hover:bg-brand-surfaceElev/60 ${
          dimmed ? 'opacity-70' : ''
        }`}
      >
        <RowBody notification={notification} />
      </button>
      {onDelete ? (
        <button
          type="button"
          onClick={(e) => {
            e.preventDefault();
            e.stopPropagation();
            onDelete(notification.id);
          }}
          aria-label="Delete notification"
          className="absolute right-2 top-2 inline-flex h-7 w-7 items-center justify-center rounded-full text-brand-textSecondary hover:bg-brand-surfaceElev hover:text-brand-down sm:opacity-0 sm:transition-opacity sm:focus:opacity-100 sm:group-hover:opacity-100"
        >
          <X size={14} strokeWidth={2.25} />
        </button>
      ) : null}
    </li>
  );
}

function RowBody({ notification }: { notification: NotificationDTO }) {
  const detail = detailLine(notification);
  return (
    <>
      <p className="font-body text-sm text-brand-textPrimary">{describe(notification)}</p>
      {detail ? (
        <p className="mt-0.5 whitespace-pre-wrap break-words font-body text-xs text-brand-textSecondary">
          “{detail}”
        </p>
      ) : null}
      <p className="mt-1 font-mono text-[10px] uppercase tracking-wider text-brand-textSecondary">
        {formatRelative(notification.createdAt)}
      </p>
    </>
  );
}

function detailLine(n: NotificationDTO): string | null {
  if (!n.preview) return null;
  const kind: NotificationKind = n.kind;
  switch (kind) {
    case 'STRIKE_ISSUED': {
      const m = /^Strike \d+ issued:\s*(.*)$/i.exec(n.preview);
      return m?.[1] ? m[1] : n.preview;
    }
    case 'STOCK_FORCE_DELETED':
    case 'STOCK_FORCE_RENAMED': {
      return n.preview;
    }
    default:
      return n.preview;
  }
}

function describe(n: NotificationDTO): string {
  const actor = n.actorName ?? 'someone';
  const ticker = n.stockTicker ? `$${n.stockTicker}` : 'a stock you follow';
  const kind: NotificationKind = n.kind;
  switch (kind) {
    case 'COMMENT_ON_HELD_STOCK':
      return `New comment on ${ticker}`;
    case 'REPLY_TO_YOUR_COMMENT':
      return `New reply to your comment on ${ticker}`;
    case 'REACTION_ON_YOUR_COMMENT':
      return `New reaction on your comment on ${ticker}`;
    case 'BUY_ON_YOUR_STOCK':
      return `Someone bought ${ticker}`;
    case 'SELL_ON_YOUR_STOCK':
      return `Someone sold ${ticker}`;
    case 'LEADERBOARD_RANK_TRADER':
      return "You're on the weekly traders leaderboard";
    case 'LEADERBOARD_RANK_CREATOR':
      return "You're on the weekly creators leaderboard";
    case 'LEADERBOARD_RANK_STOCK':
      return `${ticker} hit the weekly stocks leaderboard`;
    case 'LIKE_ON_YOUR_STOCK':
      return `New like on ${ticker}`;
    case 'REFERRAL_PAID':
      return `Referral paid out — @${actor} joined`;
    case 'STOCK_FORCE_DELETED':
      return `${ticker} was removed by a moderator`;
    case 'STOCK_FORCE_RENAMED':
      return 'A stock you held or created was renamed by a moderator';
    case 'STRIKE_ISSUED': {
      const level = parseStrikeLevel(n.preview);
      const issuedBy = n.actorName ? ` by @${n.actorName}` : '';
      return level
        ? `Strike ${level} issued${issuedBy}`
        : 'A moderator issued a strike against your account';
    }
    case 'ROLE_CHANGED':
      return parseRoleHeadline(n.preview, n.actorName);
    case 'COMMENT_BANNED':
      return n.actorName
        ? `A moderator (@${n.actorName}) banned you from commenting`
        : 'You were banned from commenting';
    case 'COMMENT_UNBANNED':
      return n.actorName
        ? `A moderator (@${n.actorName}) lifted your comment ban`
        : 'Your comment ban lifted';
    case 'STRIKE_EXPIRED':
      return 'Your 7-day ban lifted';
    case 'BALANCE_ADJUSTED': {
      const credit = parseBalanceAdjustmentSign(n.preview);
      const issuedBy = n.actorName ? ` by @${n.actorName}` : '';
      if (credit === 'credit') return `Cash added to your account${issuedBy}`;
      if (credit === 'debit') return `Cash removed from your account${issuedBy}`;
      return `A moderator adjusted your balance${issuedBy}`;
    }
    case 'PURCHASE_COMPLETED':
      return 'Purchase confirmed';
    case 'BADGE_EARNED':
      if (n.preview && /no longer hold the Mythic/i.test(n.preview)) {
        return 'You lost the Mythic badge';
      }
      if (n.preview && /now the Mythic badge holder/i.test(n.preview)) {
        return 'You earned the Mythic badge';
      }
      return 'Badge earned';
  }
}

function parseBalanceAdjustmentSign(preview: string | null): 'credit' | 'debit' | null {
  if (!preview) return null;
  if (preview.startsWith('+$')) return 'credit';
  if (preview.startsWith('-$')) return 'debit';
  return null;
}

function parseRoleHeadline(preview: string | null, actor: string | null): string {
  const issuedBy = actor ? ` by @${actor}` : '';
  if (preview) {
    const lower = preview.toLowerCase();
    if (lower.startsWith('promoted to admin')) return `You're now a full admin${issuedBy}`;
    if (lower.startsWith('promoted to watcher'))
      return `You're now a watcher (read-only admin)${issuedBy}`;
    if (lower.startsWith('removed')) return `Your admin role was removed${issuedBy}`;
  }
  return `Your admin role changed${issuedBy}`;
}

function parseStrikeLevel(preview: string | null): number | null {
  if (!preview) return null;
  const m = /^Strike (\d+)\b/i.exec(preview);
  if (!m?.[1]) return null;
  const n = Number(m[1]);
  return Number.isFinite(n) ? n : null;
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
