'use client';

import { AdminGuard } from '@/components/admin/AdminGuard';
import { AdminTabs } from '@/components/admin/AdminTabs';
import { OrbitLoaderMini } from '@/components/orbit-loader';
import { Button } from '@/components/ui/button';
import { useAuthedApi } from '@/lib/use-authed-api';
import type { ModLogRow } from '@stockwars/api-client';
import { useCallback, useEffect, useState } from 'react';

export const dynamic = 'force-dynamic';

const ACTION_OPTIONS: { value: string; label: string }[] = [
  { value: '', label: '— any —' },
  { value: 'review_report', label: 'review_report' },
  { value: 'force_delete_stock', label: 'force_delete_stock' },
  { value: 'force_rename_stock', label: 'force_rename_stock' },
  { value: 'issue_strike', label: 'issue_strike' },
  { value: 'adjust_balance', label: 'adjust_balance' },
  { value: 'delete_comment', label: 'delete_comment' },
  { value: 'ban_user_commenting', label: 'ban_user_commenting' },
];

export default function ModLogPage(): JSX.Element {
  return (
    <AdminGuard>
      <Shell />
    </AdminGuard>
  );
}

function Shell(): JSX.Element {
  const api = useAuthedApi();
  const [rows, setRows] = useState<ModLogRow[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [actionFilter, setActionFilter] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(
    async (mode: 'initial' | 'more') => {
      setLoading(true);
      try {
        const res = await api.adminListModLogV2({
          limit: 50,
          cursor: mode === 'more' ? (cursor ?? undefined) : undefined,
          action: actionFilter || undefined,
        });
        setRows((prev) => (mode === 'initial' ? res.rows : [...prev, ...res.rows]));
        setCursor(res.nextCursor);
        setError(null);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Failed to load mod log.');
      } finally {
        setLoading(false);
      }
    },
    [api, cursor, actionFilter],
  );

  // biome-ignore lint/correctness/useExhaustiveDependencies: actionFilter is an intentional refetch trigger; load reads the latest filters via closure
  useEffect(() => {
    void load('initial');
  }, [actionFilter]);

  return (
    <main className="container py-8">
      <h1 className="mb-2 font-display text-2xl text-brand-textPrimary">Moderation</h1>
      <p className="mb-6 font-body text-sm text-brand-textSecondary">
        Audit trail of every admin action. Newest first.
      </p>
      <AdminTabs />

      <div className="mb-4 flex flex-wrap items-center gap-2">
        <label className="flex items-center gap-2 font-mono text-[10px] uppercase tracking-wider text-brand-textSecondary">
          Action
          <select
            value={actionFilter}
            onChange={(e) => setActionFilter(e.target.value)}
            className="rounded-md border border-border bg-brand-surface px-2 py-1 font-body text-xs text-brand-textPrimary"
          >
            {ACTION_OPTIONS.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
        </label>
      </div>

      {error ? <p className="mb-3 text-brand-down">{error}</p> : null}

      {rows.length === 0 && !loading ? (
        <p className="text-brand-textSecondary">Mod log is empty.</p>
      ) : null}

      <ul className="space-y-2">
        {rows.map((row) => (
          <li
            key={row.id}
            className="grid grid-cols-[auto_auto_1fr] items-start gap-3 rounded-md border border-border bg-brand-surface px-3 py-2 font-mono text-xs"
          >
            <span className="text-brand-textSecondary">
              {new Date(row.createdAt).toLocaleString()}
            </span>
            <span className="rounded-full bg-brand-surfaceElev px-2 py-0.5 text-[10px] uppercase tracking-wider text-brand-textSecondary">
              {row.action}
            </span>
            <span className="break-words text-brand-textPrimary">
              {row.reason ?? <span className="text-brand-textSecondary">(no note)</span>}
              <span className="ml-2 text-brand-textSecondary">target: {row.targetId}</span>
              <span className="ml-2 text-brand-textSecondary">admin: {row.adminId}</span>
            </span>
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
    </main>
  );
}
