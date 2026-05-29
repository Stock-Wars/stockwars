'use client';

import { AdminGuard } from '@/components/admin/AdminGuard';
import { AdminTabs } from '@/components/admin/AdminTabs';
import { WriteOnly } from '@/components/admin/admin-role-context';
import { OrbitLoaderInline } from '@/components/orbit-loader';
import { Button } from '@/components/ui/button';
import { useAuthedApi } from '@/lib/use-authed-api';
import { type AdminRole, type AdminUserListRow, ApiError } from '@stockwars/api-client';
import { useCallback, useEffect, useState } from 'react';

export const dynamic = 'force-dynamic';

const ROLE_LABEL: Record<AdminRole, string> = {
  ADMIN: 'Full admin',
  WATCHER: 'Watcher (read-only)',
  NONE: 'No role',
};

export default function PromotionPage(): JSX.Element {
  return (
    <AdminGuard>
      <Shell />
    </AdminGuard>
  );
}

function Shell(): JSX.Element {
  const api = useAuthedApi();
  const [rows, setRows] = useState<AdminUserListRow[]>([]);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [pendingId, setPendingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.adminListUsers({ q: search || undefined, limit: 100 });
      setRows(res.users);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load users.');
    } finally {
      setLoading(false);
    }
  }, [api, search]);

  // Debounced refetch on search.
  // biome-ignore lint/correctness/useExhaustiveDependencies: search is an intentional debounced refetch trigger; load reads the latest value via closure
  useEffect(() => {
    const handle = setTimeout(() => {
      void load();
    }, 300);
    return () => clearTimeout(handle);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [search]);

  const setRole = async (userId: string, role: AdminRole) => {
    setPendingId(userId);
    setError(null);
    try {
      const res = await api.adminSetUserRole(userId, { role });
      setRows((prev) =>
        prev.map((r) =>
          r.id === userId ? { ...r, isAdmin: res.user.isAdmin, isWatcher: res.user.isWatcher } : r,
        ),
      );
    } catch (err) {
      if (err instanceof ApiError) {
        const body = err.body as { message?: string; error?: string } | null;
        setError(body?.message ?? body?.error ?? 'Role change failed.');
      } else {
        setError(err instanceof Error ? err.message : 'Role change failed.');
      }
    } finally {
      setPendingId(null);
    }
  };

  // Sort: full admins first, then watchers, then everyone else.
  const sorted = [...rows].sort((a, b) => {
    const score = (u: AdminUserListRow) => (u.isAdmin ? 2 : u.isWatcher ? 1 : 0);
    return score(b) - score(a);
  });

  return (
    <main className="container py-8">
      <h1 className="mb-2 font-display text-2xl text-brand-textPrimary">Promotion</h1>
      <p className="mb-6 font-body text-sm text-brand-textSecondary">
        Grant or revoke admin access. Full admins can do everything; watchers can see every admin
        page but their write requests get 403'd by the server.
      </p>
      <AdminTabs />

      <input
        type="text"
        value={search}
        onChange={(e) => setSearch(e.target.value)}
        placeholder="Search username…"
        className="mb-4 w-full max-w-sm rounded-md border border-border bg-brand-surface px-3 py-2 font-body text-sm text-brand-textPrimary"
      />

      {error ? <p className="mb-3 font-mono text-xs text-brand-down">{error}</p> : null}

      {loading && rows.length === 0 ? (
        <OrbitLoaderInline />
      ) : (
        <ul className="space-y-2">
          {sorted.map((u) => (
            <UserRow
              key={u.id}
              user={u}
              pending={pendingId === u.id}
              onSetRole={(r) => setRole(u.id, r)}
            />
          ))}
        </ul>
      )}
    </main>
  );
}

function UserRow({
  user,
  pending,
  onSetRole,
}: {
  user: AdminUserListRow;
  pending: boolean;
  onSetRole: (role: AdminRole) => void;
}): JSX.Element {
  const role: AdminRole = user.isAdmin ? 'ADMIN' : user.isWatcher ? 'WATCHER' : 'NONE';
  const tone =
    role === 'ADMIN'
      ? 'bg-brand-lime/20 text-brand-lime'
      : role === 'WATCHER'
        ? 'bg-brand-gold/20 text-brand-gold'
        : 'bg-brand-surfaceElev text-brand-textSecondary';
  return (
    <li className="flex flex-wrap items-center gap-3 rounded-md border border-border bg-brand-surface px-3 py-2">
      <span
        className={`rounded-full px-2 py-0.5 font-mono text-[9px] uppercase tracking-wider ${tone}`}
      >
        {ROLE_LABEL[role]}
      </span>
      <span className="font-body text-sm text-brand-textPrimary">@{user.username}</span>
      {user.email ? (
        <span className="font-mono text-[10px] text-brand-textSecondary">{user.email}</span>
      ) : null}
      <WriteOnly
        fallback={
          <span className="ml-auto font-mono text-[10px] uppercase tracking-wider text-brand-textSecondary">
            view only
          </span>
        }
      >
        <div className="ml-auto flex flex-wrap gap-2">
          {role !== 'ADMIN' ? (
            <Button type="button" size="sm" onClick={() => onSetRole('ADMIN')} disabled={pending}>
              Make admin
            </Button>
          ) : null}
          {role !== 'WATCHER' ? (
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => onSetRole('WATCHER')}
              disabled={pending}
            >
              Make watcher
            </Button>
          ) : null}
          {role !== 'NONE' ? (
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => {
                if (confirm(`Remove ${ROLE_LABEL[role]} from @${user.username}?`)) {
                  onSetRole('NONE');
                }
              }}
              disabled={pending}
            >
              Remove role
            </Button>
          ) : null}
        </div>
      </WriteOnly>
    </li>
  );
}
