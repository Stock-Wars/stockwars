'use client';

import { Button } from '@/components/ui/button';
import { useAuthedApi } from '@/lib/use-authed-api';
import { useUser } from '@clerk/nextjs';
import { ApiError, type ModCommentRow, type ModLogRow } from '@stockwars/api-client';
import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';

// Skip static prerender — this page calls useUser() and the build
// runs without Clerk env vars in waitlist-only deploys, which would
// throw "useUser can only be used within <ClerkProvider />".
export const dynamic = 'force-dynamic';

const ONE_DAY_MS = 24 * 60 * 60 * 1000;
const ONE_WEEK_MS = 7 * ONE_DAY_MS;
// "Forever" sets the ban 100 years out — far enough to mean indefinite,
// finite so the existing `commentBannedUntil > now` check is one
// codepath instead of also handling null-as-infinite.
const FOREVER_MS = 100 * 365 * ONE_DAY_MS;

type Tab = 'comments' | 'log';

export default function AdminCommentsPage() {
  const { user, isLoaded } = useUser();
  const [tab, setTab] = useState<Tab>('comments');

  // We don't have an isAdmin signal in Clerk metadata yet — the server
  // is the source of truth and rejects non-admins via 403. The page
  // still renders; non-admins just see the friendly fallback below.
  if (!isLoaded) return <main className="container py-12">Loading…</main>;
  if (!user) {
    return (
      <main className="container py-12">
        <p className="text-brand-textSecondary">Sign in to view this page.</p>
      </main>
    );
  }

  return (
    <main className="container py-8">
      <h1 className="mb-2 font-display text-2xl text-brand-textPrimary">Moderation</h1>
      <p className="mb-6 font-body text-sm text-brand-textSecondary">
        Admin-only. Non-admin requests are rejected by the server.
      </p>
      <div className="mb-6 inline-flex overflow-hidden rounded-md border border-border">
        {(['comments', 'log'] as const).map((t) => (
          <button
            key={t}
            type="button"
            onClick={() => setTab(t)}
            className={`px-4 py-2 font-mono text-xs uppercase tracking-wider transition-colors ${
              tab === t
                ? 'bg-brand-lime text-brand-midnight'
                : 'text-brand-textSecondary hover:bg-brand-surfaceElev hover:text-brand-textPrimary'
            }`}
          >
            {t === 'comments' ? 'Recent comments' : 'Mod log'}
          </button>
        ))}
      </div>
      {tab === 'comments' ? <CommentsTab /> : <LogTab />}
    </main>
  );
}

function CommentsTab() {
  const api = useAuthedApi();
  const [rows, setRows] = useState<ModCommentRow[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [forbidden, setForbidden] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(
    async (mode: 'initial' | 'more') => {
      try {
        const res = await api.adminListComments(
          mode === 'initial' ? { limit: 50 } : { limit: 50, cursor: cursor ?? undefined },
        );
        setRows((prev) => (mode === 'initial' ? res.rows : [...prev, ...res.rows]));
        setCursor(res.nextCursor);
      } catch (err) {
        if (err instanceof ApiError && err.status === 403) setForbidden(true);
        else setError('Failed to load comments.');
      } finally {
        setLoading(false);
      }
    },
    [api, cursor],
  );

  // biome-ignore lint/correctness/useExhaustiveDependencies: load() is intentionally invoked once on mount; cursor changes happen via the explicit "Load more" button
  useEffect(() => {
    setLoading(true);
    void load('initial');
  }, []);

  const onDelete = async (row: ModCommentRow) => {
    if (!confirm(`Delete comment by @${row.user.username}?`)) return;
    try {
      await api.deleteComment(row.stock.id, row.id);
      setRows((prev) =>
        prev.map((r) => (r.id === row.id ? { ...r, deletedAt: new Date().toISOString() } : r)),
      );
    } catch {
      setError('Delete failed.');
    }
  };

  const onBan = async (row: ModCommentRow, durationMs: number | null) => {
    const until = durationMs === null ? null : new Date(Date.now() + durationMs).toISOString();
    try {
      const res = await api.adminBanUserCommenting(row.user.id, { until: until ?? null });
      setRows((prev) =>
        prev.map((r) =>
          r.user.id === row.user.id
            ? { ...r, user: { ...r.user, commentBannedUntil: res.commentBannedUntil } }
            : r,
        ),
      );
    } catch {
      setError('Ban failed.');
    }
  };

  if (forbidden) {
    return <p className="text-brand-down">Admin only.</p>;
  }
  if (loading) return <p className="text-brand-textSecondary">Loading…</p>;

  return (
    <div>
      {error ? <p className="mb-3 text-brand-down">{error}</p> : null}
      <ul className="space-y-3">
        {rows.map((row) => (
          <li
            key={row.id}
            className={`rounded-md border border-border bg-brand-surface p-3 ${
              row.deletedAt ? 'opacity-50' : ''
            }`}
          >
            <div className="mb-1 flex flex-wrap items-center gap-3 font-mono text-xs">
              <Link
                href={`/s/${encodeURIComponent(row.stock.ticker)}`}
                className="text-brand-lime hover:underline"
              >
                ${row.stock.ticker}
              </Link>
              <span className="text-brand-textPrimary">@{row.user.username}</span>
              {row.user.commentBannedUntil ? (
                <span className="rounded-full bg-brand-down/20 px-2 py-0.5 text-[10px] uppercase text-brand-down">
                  banned · until {new Date(row.user.commentBannedUntil).toLocaleString()}
                </span>
              ) : null}
              {row.parentId ? (
                <span className="rounded-full bg-brand-surfaceElev px-2 py-0.5 text-[10px] uppercase text-brand-textSecondary">
                  reply
                </span>
              ) : null}
              {row.deletedAt ? (
                <span className="rounded-full bg-brand-surfaceElev px-2 py-0.5 text-[10px] uppercase text-brand-textSecondary">
                  deleted
                </span>
              ) : null}
            </div>
            <p className="whitespace-pre-wrap break-words font-body text-sm text-brand-textPrimary">
              {row.body}
            </p>
            <div className="mt-2 flex flex-wrap items-center gap-2 font-mono text-[10px] uppercase tracking-wider">
              <span className="text-brand-textSecondary">
                {new Date(row.createdAt).toLocaleString()}
              </span>
              {!row.deletedAt ? (
                <button
                  type="button"
                  onClick={() => onDelete(row)}
                  className="text-brand-down hover:text-brand-textPrimary"
                >
                  delete
                </button>
              ) : null}
              <button
                type="button"
                onClick={() => onBan(row, ONE_DAY_MS)}
                className="text-brand-textSecondary hover:text-brand-down"
              >
                ban 24h
              </button>
              <button
                type="button"
                onClick={() => onBan(row, ONE_WEEK_MS)}
                className="text-brand-textSecondary hover:text-brand-down"
              >
                ban 7d
              </button>
              <button
                type="button"
                onClick={() => onBan(row, FOREVER_MS)}
                className="text-brand-textSecondary hover:text-brand-down"
              >
                ban forever
              </button>
              {row.user.commentBannedUntil ? (
                <button
                  type="button"
                  onClick={() => onBan(row, null)}
                  className="text-brand-textSecondary hover:text-brand-lime"
                >
                  unban
                </button>
              ) : null}
            </div>
          </li>
        ))}
      </ul>
      {cursor ? (
        <div className="mt-4 text-center">
          <Button type="button" variant="outline" onClick={() => load('more')}>
            Load more
          </Button>
        </div>
      ) : null}
    </div>
  );
}

function LogTab() {
  const api = useAuthedApi();
  const [rows, setRows] = useState<ModLogRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [forbidden, setForbidden] = useState(false);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await api.adminListModLog({ limit: 100 });
        if (!cancelled) setRows(res.rows);
      } catch (err) {
        if (err instanceof ApiError && err.status === 403) setForbidden(true);
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [api]);

  if (forbidden) return <p className="text-brand-down">Admin only.</p>;
  if (loading) return <p className="text-brand-textSecondary">Loading…</p>;
  if (rows.length === 0) return <p className="text-brand-textSecondary">No mod actions yet.</p>;

  return (
    <ul className="space-y-2 font-mono text-xs">
      {rows.map((row) => (
        <li
          key={row.id}
          className="flex flex-wrap items-center gap-3 rounded-md border border-border bg-brand-surface px-3 py-2"
        >
          <span className="text-brand-textSecondary">
            {new Date(row.createdAt).toLocaleString()}
          </span>
          <span className="text-brand-textPrimary">{row.action}</span>
          <span className="text-brand-textSecondary">target: {row.targetId}</span>
          <span className="text-brand-textSecondary">admin: {row.adminId}</span>
          {row.reason ? (
            <span className="text-brand-textSecondary">reason: {row.reason}</span>
          ) : null}
        </li>
      ))}
    </ul>
  );
}
