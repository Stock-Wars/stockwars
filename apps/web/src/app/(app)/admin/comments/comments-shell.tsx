'use client';

import { WriteOnly } from '@/components/admin/admin-role-context';
import { OrbitLoaderInline, OrbitLoaderMini } from '@/components/orbit-loader';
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

// Comment-ban duration constants live alongside the controls now
// (see CommentBanControls in the user admin detail page) — this
// shell only deletes/lists comments, no ban actions.

type Tab = 'comments' | 'log';

export default function AdminCommentsPage() {
  const { user, isLoaded } = useUser();
  const [tab, setTab] = useState<Tab>('comments');

  // We don't have an isAdmin signal in Clerk metadata yet — the server
  // is the source of truth and rejects non-admins via 403. The page
  // still renders; non-admins just see the friendly fallback below.
  if (!isLoaded)
    return (
      <main className="container py-12">
        <OrbitLoaderInline />
      </main>
    );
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
  const [search, setSearch] = useState('');

  const load = useCallback(
    async (mode: 'initial' | 'more') => {
      setLoading(true);
      try {
        const res = await api.adminListComments({
          limit: 50,
          q: search || undefined,
          cursor: mode === 'more' ? (cursor ?? undefined) : undefined,
        });
        setRows((prev) => (mode === 'initial' ? res.rows : [...prev, ...res.rows]));
        setCursor(res.nextCursor);
      } catch (err) {
        if (err instanceof ApiError && err.status === 403) setForbidden(true);
        else setError('Failed to load comments.');
      } finally {
        setLoading(false);
      }
    },
    [api, cursor, search],
  );

  // Debounced refetch on search change. Cursor reset is implicit via
  // mode='initial'.
  // biome-ignore lint/correctness/useExhaustiveDependencies: load is intentionally redefined per render; the search trigger drives the effect
  useEffect(() => {
    const handle = setTimeout(() => {
      void load('initial');
    }, 300);
    return () => clearTimeout(handle);
  }, [search]);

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

  if (forbidden) {
    return <p className="text-brand-down">Admin only.</p>;
  }

  return (
    <div>
      <input
        type="text"
        value={search}
        onChange={(e) => setSearch(e.target.value)}
        placeholder="Search body, @username, or $ticker…"
        className="mb-4 w-full max-w-sm rounded-md border border-border bg-brand-surface px-3 py-2 font-body text-sm text-brand-textPrimary"
      />
      {error ? <p className="mb-3 text-brand-down">{error}</p> : null}
      {loading && rows.length === 0 ? (
        <OrbitLoaderInline />
      ) : rows.length === 0 ? (
        <p className="text-brand-textSecondary">
          {search ? `No comments matching "${search}".` : 'No comments yet.'}
        </p>
      ) : null}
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
              {/* Username links to the user's admin detail page —
                  that's where the comment-ban controls live now. */}
              <Link
                href={`/admin/users/${encodeURIComponent(row.user.id)}`}
                className="text-brand-textPrimary hover:text-brand-lime hover:underline"
              >
                @{row.user.username}
              </Link>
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
                <WriteOnly>
                  <button
                    type="button"
                    onClick={() => onDelete(row)}
                    className="text-brand-down hover:text-brand-textPrimary"
                  >
                    delete
                  </button>
                </WriteOnly>
              ) : null}
              {/* Ban controls moved to the user's admin detail page so
                  the comment row stays focused on the comment itself.
                  Click the @username above to manage. */}
            </div>
          </li>
        ))}
      </ul>
      {cursor ? (
        <div className="mt-4 text-center">
          <Button type="button" variant="outline" onClick={() => load('more')} disabled={loading}>
            {loading ? <OrbitLoaderMini /> : 'Load more'}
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
  if (loading) return <OrbitLoaderInline />;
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
