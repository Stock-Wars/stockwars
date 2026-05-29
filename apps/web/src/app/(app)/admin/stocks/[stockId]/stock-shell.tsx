'use client';

import { AdminGuard } from '@/components/admin/AdminGuard';
import { AdminTabs } from '@/components/admin/AdminTabs';
import { ForceDeleteStockModal } from '@/components/admin/ForceDeleteStockModal';
import { ForceRenameStockModal } from '@/components/admin/ForceRenameStockModal';
import { WriteOnly } from '@/components/admin/admin-role-context';
import { Button } from '@/components/ui/button';
import { useAuthedApi } from '@/lib/use-authed-api';
import {
  type AdminStockDetailResponse,
  formatDollars,
  formatPctOfSupply,
  formatPrice,
} from '@stockwars/api-client';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';

export const dynamic = 'force-dynamic';

export default function AdminStockPage(): JSX.Element {
  return (
    <AdminGuard>
      <Shell />
    </AdminGuard>
  );
}

function Shell(): JSX.Element {
  const params = useParams<{ stockId: string }>();
  const stockId = params?.stockId ?? '';
  const api = useAuthedApi();
  const [data, setData] = useState<AdminStockDetailResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [renameOpen, setRenameOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);

  const fetchData = useCallback(async () => {
    if (!stockId) return;
    try {
      const res = await api.adminGetStockDetail(stockId);
      setData(res);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load stock.');
    }
  }, [api, stockId]);

  useEffect(() => {
    void fetchData();
  }, [fetchData]);

  if (error) {
    return (
      <main className="container py-8">
        <AdminTabs />
        <p className="text-brand-down">{error}</p>
      </main>
    );
  }

  if (!data) {
    return (
      <main className="container py-8">
        <AdminTabs />
        <p className="text-brand-textSecondary">Loading stock…</p>
      </main>
    );
  }

  const { stock } = data;
  const isRemoved = stock.forceDeletedAt !== null;
  const sellRatio = 1 - data.buyRatio;
  // For force-deleted stocks the live ticker is a `_DEL_<id>`
  // sentinel; the heading always shows the original so admins can
  // recognize the row.
  const displayTicker = isRemoved ? (stock.originalTicker ?? stock.ticker) : stock.ticker;
  const displayName = isRemoved ? (stock.originalName ?? stock.displayName) : stock.displayName;

  return (
    <main className="container py-8">
      <h1 className="mb-1 font-display text-2xl text-brand-textPrimary">
        ${displayTicker} · {displayName}
      </h1>
      <p className="mb-6 font-mono text-[10px] uppercase tracking-wider text-brand-textSecondary">
        creator{' '}
        <Link
          href={`/admin/users/${encodeURIComponent(stock.creator.id)}`}
          className="text-brand-lime hover:underline"
        >
          @{stock.creator.username}
        </Link>{' '}
        · created {new Date(stock.createdAt).toLocaleDateString()}
        {isRemoved ? <> · removed</> : null}
      </p>
      <AdminTabs />

      {stock.forceDeletedAt !== null ? (
        <div className="mb-6 rounded-md border border-brand-down/40 bg-brand-down/10 p-3 font-mono text-xs text-brand-down">
          This stock has been force-removed ({new Date(stock.forceDeletedAt).toLocaleString()}).
          It's hidden from public surfaces; existing holders were settled.
        </div>
      ) : null}

      <section className="mb-6 grid grid-cols-2 gap-3 md:grid-cols-4">
        <Card label="Price" value={formatPrice(stock.priceCentiCents)} />
        <Card label="Market cap" value={formatDollars(stock.marketCapCents, { compact: true })} />
        <Card label="ATH price" value={formatPrice(stock.athPriceCentiCents)} tone="success" />
        <Card label="24h volume" value={formatDollars(stock.volume24hCents, { compact: true })} />
        <Card label="Holders" value={stock.holderCount} />
        <Card label="Likes" value={stock.likeCount} />
        <Card label="Views" value={stock.viewerCount} />
        <Card
          label="Listing progress"
          value={`${stock.listingProgressPct.toFixed(1)}%`}
          tone={stock.listingProgressPct >= 100 ? 'success' : 'neutral'}
        />
      </section>

      <section className="mb-6 flex flex-wrap items-center gap-2">
        {stock.isTrending ? (
          <span className="rounded-full bg-brand-lime/20 px-2 py-0.5 font-mono text-[10px] uppercase tracking-wider text-brand-lime">
            trending
          </span>
        ) : null}
        {stock.status === 'LISTED' ? (
          <span className="rounded-full bg-brand-gold/20 px-2 py-0.5 font-mono text-[10px] uppercase tracking-wider text-brand-gold">
            listed
          </span>
        ) : null}
        <span className="rounded-full bg-brand-surfaceElev px-2 py-0.5 font-mono text-[10px] uppercase tracking-wider text-brand-textSecondary">
          status: {stock.status.toLowerCase()}
        </span>
      </section>

      {!isRemoved ? (
        <section className="mb-8 flex flex-wrap gap-2">
          <WriteOnly>
            <Button type="button" variant="outline" onClick={() => setRenameOpen(true)}>
              Force-rename
            </Button>
            <Button type="button" onClick={() => setDeleteOpen(true)}>
              Force-delete
            </Button>
          </WriteOnly>
          <Link
            href={`/s/${encodeURIComponent(stock.ticker)}`}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-2 rounded-md border border-border bg-brand-surface px-4 py-2 font-mono text-xs uppercase tracking-wider text-brand-textSecondary hover:text-brand-lime"
          >
            Public detail ↗
          </Link>
        </section>
      ) : null}

      <section className="mb-8 grid grid-cols-1 gap-3 md:grid-cols-2">
        <Card label="Lifetime trades" value={data.buyCount + data.sellCount} tone="neutral" />
        <BuySellBar
          buyRatio={data.buyRatio}
          sellRatio={sellRatio}
          hasTrades={data.buyCount + data.sellCount > 0}
        />
      </section>

      <section className="mb-8">
        <h2 className="mb-3 font-mono text-[11px] uppercase tracking-wider text-brand-textSecondary">
          Reports against this stock ({data.reportsAgainst.length})
        </h2>
        {data.reportsAgainst.length === 0 ? (
          <p className="text-brand-textSecondary">No reports.</p>
        ) : (
          // Capped + scrollable so a noisy report history stays
          // scoped to its own card. Same pattern as the matching
          // sections on the user-detail admin page — keeps the
          // overall stock page navigable.
          <ul className="max-h-72 space-y-2 overflow-y-auto pr-1">
            {data.reportsAgainst.map((r) => (
              <li
                key={r.id}
                className="rounded-md border border-border bg-brand-surface p-3 font-body text-sm"
              >
                <div className="flex flex-wrap items-center gap-2 font-mono text-[10px] uppercase tracking-wider text-brand-textSecondary">
                  <span
                    className={`rounded-full px-2 py-0.5 ${
                      r.status === 'PENDING'
                        ? 'bg-brand-gold/20 text-brand-gold'
                        : 'bg-brand-surfaceElev text-brand-textSecondary'
                    }`}
                  >
                    {r.status}
                  </span>
                  <span>{r.reason}</span>
                  <span>{new Date(r.createdAt).toLocaleString()}</span>
                  <span>by @{r.reporter?.username ?? 'system'}</span>
                </div>
                {r.detail ? (
                  <p className="mt-1 whitespace-pre-wrap break-words text-brand-textPrimary">
                    {r.detail}
                  </p>
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="mb-8">
        <h2 className="mb-3 font-mono text-[11px] uppercase tracking-wider text-brand-textSecondary">
          Top holders ({data.topHolders.length})
        </h2>
        {data.topHolders.length === 0 ? (
          <p className="text-brand-textSecondary">No holders.</p>
        ) : (
          // Holder list scrolls vertically inside its bordered card
          // so a whale-heavy stock doesn't push every other section
          // off the page. Horizontal scroll preserved for narrow
          // viewports.
          <div className="max-h-80 overflow-auto rounded-md border border-border">
            <table className="w-full text-left">
              <thead className="bg-brand-surface font-mono text-[10px] uppercase tracking-wider text-brand-textSecondary">
                <tr>
                  <th className="px-3 py-2">Holder</th>
                  <th className="px-3 py-2 text-right">Shares</th>
                  <th className="px-3 py-2 text-right">% supply</th>
                  <th className="px-3 py-2 text-right">Mark-to-market</th>
                </tr>
              </thead>
              <tbody>
                {data.topHolders.map((h) => (
                  <tr key={h.userId} className="border-t border-border bg-brand-surface/40">
                    <td className="px-3 py-2">
                      <Link
                        href={`/admin/users/${encodeURIComponent(h.userId)}`}
                        className="font-mono text-xs text-brand-lime hover:underline"
                      >
                        @{h.username}
                      </Link>
                    </td>
                    <td className="px-3 py-2 text-right font-mono text-xs text-brand-textPrimary">
                      {Number(h.shares).toLocaleString()}
                    </td>
                    <td className="px-3 py-2 text-right font-mono text-xs text-brand-textPrimary">
                      {formatPctOfSupply(h.pctOfSupply)}
                    </td>
                    <td className="px-3 py-2 text-right font-mono text-xs text-brand-textPrimary">
                      {formatDollars(h.marketValueCents)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="mb-8">
        <h2 className="mb-3 font-mono text-[11px] uppercase tracking-wider text-brand-textSecondary">
          Recent trades ({data.recentTrades.length})
        </h2>
        {data.recentTrades.length === 0 ? (
          <p className="text-brand-textSecondary">No trades yet.</p>
        ) : (
          <div className="max-h-96 overflow-auto rounded-md border border-border">
            <table className="w-full text-left">
              <thead className="bg-brand-surface font-mono text-[10px] uppercase tracking-wider text-brand-textSecondary">
                <tr>
                  <th className="px-3 py-2">When</th>
                  <th className="px-3 py-2">Type</th>
                  <th className="px-3 py-2">User</th>
                  <th className="px-3 py-2 text-right">Shares</th>
                  <th className="px-3 py-2 text-right">Total</th>
                </tr>
              </thead>
              <tbody>
                {data.recentTrades.map((t) => (
                  <tr key={t.id} className="border-t border-border bg-brand-surface/40">
                    <td className="px-3 py-2 font-mono text-[10px] text-brand-textSecondary">
                      {new Date(t.createdAt).toLocaleString()}
                    </td>
                    <td className="px-3 py-2 font-mono text-xs">
                      <span className={t.type === 'BUY' ? 'text-brand-up' : 'text-brand-down'}>
                        {t.type}
                      </span>
                    </td>
                    <td className="px-3 py-2">
                      <Link
                        href={`/admin/users/${encodeURIComponent(t.user.id)}`}
                        className="font-mono text-xs text-brand-lime hover:underline"
                      >
                        @{t.user.username}
                      </Link>
                    </td>
                    <td className="px-3 py-2 text-right font-mono text-xs text-brand-textPrimary">
                      {Number(t.shares).toLocaleString()}
                    </td>
                    <td className="px-3 py-2 text-right font-mono text-xs text-brand-textPrimary">
                      {formatDollars(t.totalCents)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="mb-8">
        <h2 className="mb-3 font-mono text-[11px] uppercase tracking-wider text-brand-textSecondary">
          Comments ({data.comments.length})
        </h2>
        {data.comments.length === 0 ? (
          <p className="text-brand-textSecondary">No comments.</p>
        ) : (
          <ul className="max-h-80 space-y-2 overflow-y-auto pr-1">
            {data.comments.map((c) => (
              <li
                key={c.id}
                className={`rounded-md border border-border bg-brand-surface p-3 font-body text-sm ${
                  c.deletedAt ? 'opacity-50' : ''
                }`}
              >
                <div className="flex flex-wrap items-center gap-2 font-mono text-[10px] uppercase tracking-wider text-brand-textSecondary">
                  <Link
                    href={`/admin/users/${encodeURIComponent(c.user.id)}`}
                    className="text-brand-lime hover:underline"
                  >
                    @{c.user.username}
                  </Link>
                  <span>{new Date(c.createdAt).toLocaleString()}</span>
                  {c.parentId ? <span>(reply)</span> : null}
                  {c.deletedAt ? <span>(deleted)</span> : null}
                </div>
                <p className="mt-1 whitespace-pre-wrap break-words text-brand-textPrimary">
                  {c.body}
                </p>
              </li>
            ))}
          </ul>
        )}
      </section>

      <ForceRenameStockModal
        stockId={stock.id}
        currentTicker={stock.ticker}
        currentName={stock.displayName}
        open={renameOpen}
        onClose={() => setRenameOpen(false)}
        onRenamed={() => {
          void fetchData();
        }}
      />
      <ForceDeleteStockModal
        stockId={stock.id}
        ticker={stock.ticker}
        open={deleteOpen}
        onClose={() => setDeleteOpen(false)}
        onDeleted={() => {
          void fetchData();
        }}
      />
    </main>
  );
}

function Card({
  label,
  value,
  tone = 'neutral',
}: {
  label: string;
  value: string | number;
  tone?: 'neutral' | 'success' | 'attention' | 'danger';
}): JSX.Element {
  const toneClass =
    tone === 'success'
      ? 'text-brand-up'
      : tone === 'attention'
        ? 'text-brand-gold'
        : tone === 'danger'
          ? 'text-brand-down'
          : 'text-brand-textPrimary';
  return (
    <div className="rounded-xl border border-border bg-brand-surface p-4">
      <div className="font-mono text-[10px] uppercase tracking-wider text-brand-textSecondary">
        {label}
      </div>
      <div className={`mt-1 font-display text-lg ${toneClass}`}>{value}</div>
    </div>
  );
}

function BuySellBar({
  buyRatio,
  sellRatio,
  hasTrades,
}: {
  buyRatio: number;
  sellRatio: number;
  hasTrades: boolean;
}): JSX.Element {
  const buyPct = Math.round(buyRatio * 100);
  const sellPct = Math.round(sellRatio * 100);
  return (
    <div className="rounded-xl border border-border bg-brand-surface p-4">
      <div className="font-mono text-[10px] uppercase tracking-wider text-brand-textSecondary">
        Buy / sell mix (lifetime)
      </div>
      {hasTrades ? (
        <>
          <div className="mt-2 flex h-3 w-full overflow-hidden rounded-full bg-brand-surfaceElev">
            <div className="bg-brand-up" style={{ width: `${buyPct}%` }} />
            <div className="bg-brand-down" style={{ width: `${sellPct}%` }} />
          </div>
          <div className="mt-2 flex justify-between font-mono text-[10px] uppercase tracking-wider">
            <span className="text-brand-up">{buyPct}% buys</span>
            <span className="text-brand-down">{sellPct}% sells</span>
          </div>
        </>
      ) : (
        <p className="mt-2 font-mono text-xs text-brand-textSecondary">
          No trades yet — bar appears once activity starts.
        </p>
      )}
    </div>
  );
}
