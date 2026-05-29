'use client';

import { AdminGuard } from '@/components/admin/AdminGuard';
import { AdminTabs } from '@/components/admin/AdminTabs';
import { OrbitLoaderMini } from '@/components/orbit-loader';
import { Button } from '@/components/ui/button';
import { useAuthedApi } from '@/lib/use-authed-api';
import { type AdminStockListRow, formatDollars } from '@stockwars/api-client';
import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';

export const dynamic = 'force-dynamic';

export default function StocksPage(): JSX.Element {
  return (
    <AdminGuard>
      <Shell />
    </AdminGuard>
  );
}

function Shell(): JSX.Element {
  const api = useAuthedApi();
  const [rows, setRows] = useState<AdminStockListRow[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  // Phase 6 follow-up: removed stocks are HIDDEN by default.
  // Toggle to surface them when an audit is needed.
  const [includeRemoved, setIncludeRemoved] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(
    async (mode: 'initial' | 'more') => {
      setLoading(true);
      try {
        const res = await api.adminListStocks({
          q: search || undefined,
          includeRemoved: includeRemoved || undefined,
          cursor: mode === 'more' ? (cursor ?? undefined) : undefined,
          limit: 50,
        });
        setRows((prev) => (mode === 'initial' ? res.stocks : [...prev, ...res.stocks]));
        setCursor(res.nextCursor);
        setError(null);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Failed to load stocks.');
      } finally {
        setLoading(false);
      }
    },
    [api, cursor, search, includeRemoved],
  );

  // biome-ignore lint/correctness/useExhaustiveDependencies: search/includeRemoved are intentional debounced refetch triggers; load reads the latest values via closure
  useEffect(() => {
    const handle = setTimeout(() => {
      void load('initial');
    }, 300);
    return () => clearTimeout(handle);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [search, includeRemoved]);

  return (
    <main className="container py-8">
      <h1 className="mb-2 font-display text-2xl text-brand-textPrimary">Stocks</h1>
      <p className="mb-6 font-body text-sm text-brand-textSecondary">
        Live stocks only. Toggle &ldquo;Show removed&rdquo; to include force-deleted ones for audit.
      </p>
      <AdminTabs />

      <div className="mb-4 flex flex-wrap items-center gap-3">
        <input
          type="text"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search ticker or name…"
          className="w-full max-w-sm rounded-md border border-border bg-brand-surface px-3 py-2 font-body text-sm text-brand-textPrimary"
        />
        <label className="flex items-center gap-2 font-mono text-[10px] uppercase tracking-wider text-brand-textSecondary">
          <input
            type="checkbox"
            checked={includeRemoved}
            onChange={(e) => setIncludeRemoved(e.target.checked)}
          />
          Show removed
        </label>
      </div>

      {error ? <p className="mb-3 text-brand-down">{error}</p> : null}

      {rows.length === 0 && !loading ? (
        <p className="text-brand-textSecondary">
          {search ? `No stocks matching "${search}".` : 'No stocks yet.'}
        </p>
      ) : null}

      <div className="overflow-x-auto rounded-md border border-border">
        <table className="w-full text-left">
          <thead className="bg-brand-surface font-mono text-[10px] uppercase tracking-wider text-brand-textSecondary">
            <tr>
              <th className="px-3 py-2">Ticker</th>
              <th className="px-3 py-2">Creator</th>
              <th className="px-3 py-2 text-right">Price</th>
              <th className="px-3 py-2 text-right">Mkt cap</th>
              <th className="px-3 py-2 text-right">24h vol</th>
              <th className="px-3 py-2 text-right">Holders</th>
              <th className="px-3 py-2">State</th>
              <th className="px-3 py-2 text-right" />
            </tr>
          </thead>
          <tbody>
            {rows.map((s) => (
              <StockRow key={s.id} stock={s} />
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

function StockRow({ stock }: { stock: AdminStockListRow }): JSX.Element {
  const stateLabel = stock.forceDeletedAt
    ? 'removed'
    : stock.status === 'LISTED'
      ? 'listed'
      : stock.status.toLowerCase();
  const stateTone = stock.forceDeletedAt
    ? 'bg-brand-down/20 text-brand-down'
    : stock.status === 'LISTED'
      ? 'bg-brand-lime/20 text-brand-lime'
      : stock.status === 'ACTIVE'
        ? 'bg-brand-up/20 text-brand-up'
        : 'bg-brand-surfaceElev text-brand-textSecondary';
  // Force-deleted stocks have their live `ticker` rewritten to a
  // sentinel; admin display always prefers the original. Strike-through
  // styling on the row makes the "this is gone" status pop visually.
  const isRemoved = stock.forceDeletedAt !== null;
  const displayTicker = isRemoved ? (stock.originalTicker ?? stock.ticker) : stock.ticker;
  return (
    <tr className="border-t border-border bg-brand-surface/40 font-body text-sm">
      <td className="px-3 py-2">
        <span
          className={`font-mono text-xs ${isRemoved ? 'text-brand-textSecondary line-through' : 'text-brand-textPrimary'}`}
        >
          ${displayTicker}
        </span>
        <span className="ml-2 font-body text-xs text-brand-textSecondary">{stock.displayName}</span>
      </td>
      <td className="px-3 py-2">
        <Link
          href={`/admin/users/${encodeURIComponent(stock.creator.id)}`}
          className="font-mono text-xs text-brand-lime hover:underline"
        >
          @{stock.creator.username}
        </Link>
      </td>
      <td className="px-3 py-2 text-right font-mono text-xs text-brand-textPrimary">
        {formatDollars(stock.priceCents)}
      </td>
      <td className="px-3 py-2 text-right font-mono text-xs text-brand-textPrimary">
        {formatDollars(stock.marketCapCents, { compact: true })}
      </td>
      <td className="px-3 py-2 text-right font-mono text-xs text-brand-textPrimary">
        {formatDollars(stock.volume24hCents, { compact: true })}
      </td>
      <td className="px-3 py-2 text-right font-mono text-xs text-brand-textPrimary">
        {stock.holderCount}
      </td>
      <td className="px-3 py-2">
        <span
          className={`rounded-full px-2 py-0.5 font-mono text-[9px] uppercase tracking-wider ${stateTone}`}
        >
          {stateLabel}
        </span>
      </td>
      <td className="px-3 py-2 text-right">
        <Link
          href={`/admin/stocks/${encodeURIComponent(stock.id)}`}
          className="font-mono text-[10px] uppercase tracking-wider text-brand-lime hover:underline"
        >
          Open →
        </Link>
      </td>
    </tr>
  );
}
