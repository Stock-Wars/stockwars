'use client';

import { AdminGuard } from '@/components/admin/AdminGuard';
import { AdminTabs } from '@/components/admin/AdminTabs';
import { OrbitLoaderMini } from '@/components/orbit-loader';
import { Button } from '@/components/ui/button';
import { useAuthedApi } from '@/lib/use-authed-api';
import { type AdminUserListRow, formatDollars } from '@stockwars/api-client';
import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';

export const dynamic = 'force-dynamic';

export default function UsersPage(): JSX.Element {
  return (
    <AdminGuard>
      <Shell />
    </AdminGuard>
  );
}

function Shell(): JSX.Element {
  const api = useAuthedApi();
  const [rows, setRows] = useState<AdminUserListRow[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');

  const load = useCallback(
    async (mode: 'initial' | 'more') => {
      setLoading(true);
      try {
        const res = await api.adminListUsers({
          q: search || undefined,
          cursor: mode === 'more' ? (cursor ?? undefined) : undefined,
          limit: 50,
        });
        setRows((prev) => (mode === 'initial' ? res.users : [...prev, ...res.users]));
        setCursor(res.nextCursor);
        setError(null);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Failed to load users.');
      } finally {
        setLoading(false);
      }
    },
    [api, cursor, search],
  );

  // Refetch on search change. Debounce by 300ms so each keystroke
  // doesn't slam the API. cursor reset is implicit (mode='initial').
  // biome-ignore lint/correctness/useExhaustiveDependencies: search is an intentional debounced refetch trigger; load reads the latest value via closure
  useEffect(() => {
    const handle = setTimeout(() => {
      void load('initial');
    }, 300);
    return () => clearTimeout(handle);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [search]);

  return (
    <main className="container py-8">
      <h1 className="mb-2 font-display text-2xl text-brand-textPrimary">Moderation</h1>
      <p className="mb-6 font-body text-sm text-brand-textSecondary">
        Every user. Click into one for full history + edit balance.
      </p>
      <AdminTabs />

      <input
        type="text"
        value={search}
        onChange={(e) => setSearch(e.target.value)}
        placeholder="Search username…"
        className="mb-4 w-full max-w-sm rounded-md border border-border bg-brand-surface px-3 py-2 font-body text-sm text-brand-textPrimary"
      />

      {error ? <p className="mb-3 text-brand-down">{error}</p> : null}

      {rows.length === 0 && !loading ? (
        <p className="text-brand-textSecondary">
          {search ? `No users matching "${search}".` : 'No users yet.'}
        </p>
      ) : null}

      <div className="overflow-x-auto rounded-md border border-border">
        <table className="w-full text-left">
          <thead className="bg-brand-surface font-mono text-[10px] uppercase tracking-wider text-brand-textSecondary">
            <tr>
              <th className="px-3 py-2">Username</th>
              <th className="px-3 py-2">Balance</th>
              <th className="px-3 py-2">Strikes</th>
              <th className="px-3 py-2">State</th>
              <th className="px-3 py-2">Joined</th>
              <th className="px-3 py-2 text-right" />
            </tr>
          </thead>
          <tbody>
            {rows.map((u) => (
              <UserRow key={u.id} user={u} />
            ))}
          </tbody>
        </table>
      </div>

      {cursor ? (
        <div className="mt-4 text-center">
          <Button type="button" variant="outline" onClick={() => load('more')} disabled={loading}>
            {loading ? <OrbitLoaderMini /> : 'Load more'}
          </Button>
        </div>
      ) : null}
    </main>
  );
}

function UserRow({ user }: { user: AdminUserListRow }): JSX.Element {
  const banLabel = user.isBanned
    ? 'banned'
    : user.activeBanUntil && new Date(user.activeBanUntil).getTime() > Date.now()
      ? 'timeout'
      : user.isDeleted
        ? 'deleted'
        : 'active';
  const banTone =
    banLabel === 'banned'
      ? 'bg-brand-down/20 text-brand-down'
      : banLabel === 'timeout'
        ? 'bg-brand-gold/20 text-brand-gold'
        : banLabel === 'deleted'
          ? 'bg-brand-surfaceElev text-brand-textSecondary'
          : 'bg-brand-up/20 text-brand-up';
  return (
    <tr className="border-t border-border bg-brand-surface/40 font-body text-sm">
      <td className="px-3 py-2">
        <span className="text-brand-textPrimary">@{user.username}</span>
        {user.isAdmin ? (
          <span className="ml-2 rounded-full bg-brand-lime/20 px-2 py-0.5 font-mono text-[9px] uppercase tracking-wider text-brand-lime">
            admin
          </span>
        ) : null}
      </td>
      <td className="px-3 py-2 font-mono text-xs text-brand-textPrimary">
        {formatDollars(user.cashBalanceCents)}
      </td>
      <td className="px-3 py-2 font-mono text-xs text-brand-textPrimary">{user.strikes}</td>
      <td className="px-3 py-2">
        <span
          className={`rounded-full px-2 py-0.5 font-mono text-[9px] uppercase tracking-wider ${banTone}`}
        >
          {banLabel}
        </span>
      </td>
      <td className="px-3 py-2 font-mono text-[10px] text-brand-textSecondary">
        {new Date(user.createdAt).toLocaleDateString()}
      </td>
      <td className="px-3 py-2 text-right">
        <Link
          href={`/admin/users/${encodeURIComponent(user.id)}`}
          className="font-mono text-[10px] uppercase tracking-wider text-brand-lime hover:underline"
        >
          Open →
        </Link>
      </td>
    </tr>
  );
}
