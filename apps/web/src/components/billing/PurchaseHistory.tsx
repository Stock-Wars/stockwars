'use client';

import { OrbitLoaderInline, OrbitLoaderMini } from '@/components/orbit-loader';
import { Button } from '@/components/ui/button';
import { useAuthedApi } from '@/lib/use-authed-api';
import { cn } from '@/lib/utils';
import { type PurchaseRow, formatDollars } from '@stockwars/api-client';
import { type FC, useEffect, useState } from 'react';

/**
 * Phase 7: paginated purchase history. Cursor-based to match the
 * API; loads page 1 on mount and exposes a "Load more" button when
 * there's a next cursor.
 *
 * Status pills:
 *   - COMPLETED: lime
 *   - REFUNDED / PARTIAL_REFUND: gold (refund text)
 *   - FAILED / PENDING: muted neutral
 */

const PAGE_SIZE = 20;

function formatUsdCents(cents: number): string {
  return `$${(cents / 100).toFixed(2)}`;
}

function formatDate(iso: string): string {
  return new Date(iso).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

function statusLabel(row: PurchaseRow): { text: string; tone: 'success' | 'gold' | 'muted' } {
  switch (row.status) {
    case 'COMPLETED':
      return { text: 'Completed', tone: 'success' };
    case 'REFUNDED':
      return { text: 'Refunded', tone: 'gold' };
    case 'PARTIAL_REFUND':
      return { text: 'Partial refund', tone: 'gold' };
    case 'FAILED':
      return { text: 'Failed', tone: 'muted' };
    case 'PENDING':
      return { text: 'Pending', tone: 'muted' };
    default:
      return { text: row.status, tone: 'muted' };
  }
}

export const PurchaseHistory: FC = () => {
  const api = useAuthedApi();
  const [rows, setRows] = useState<PurchaseRow[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    api
      .getMyPurchases({ limit: PAGE_SIZE })
      .then((res) => {
        if (cancelled) return;
        setRows(res.items);
        setNextCursor(res.nextCursor);
      })
      .catch(() => {
        if (cancelled) return;
        setErr("Couldn't load purchase history.");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [api]);

  const loadMore = async () => {
    if (!nextCursor) return;
    setLoadingMore(true);
    try {
      const res = await api.getMyPurchases({ limit: PAGE_SIZE, cursor: nextCursor });
      setRows((prev) => [...prev, ...res.items]);
      setNextCursor(res.nextCursor);
    } catch {
      setErr("Couldn't load more.");
    } finally {
      setLoadingMore(false);
    }
  };

  return (
    <section className="rounded-2xl border border-border bg-brand-surface p-6">
      <h2 className="font-display text-lg text-brand-textPrimary">Purchase history</h2>
      {loading ? (
        <OrbitLoaderInline className="mt-3" />
      ) : err ? (
        <p className="mt-3 text-sm text-brand-down">{err}</p>
      ) : rows.length === 0 ? (
        <p className="mt-3 text-sm text-brand-textSecondary">No purchases yet.</p>
      ) : (
        <ul className="mt-4 divide-y divide-border">
          {rows.map((row) => {
            const status = statusLabel(row);
            return (
              <li key={row.id} className="flex items-start justify-between gap-4 py-3 text-sm">
                <div className="min-w-0 flex-1">
                  <div className="font-mono text-brand-textPrimary">
                    {formatUsdCents(row.amountCents)} USD
                  </div>
                  <div className="text-xs text-brand-textSecondary">
                    {row.packTier
                      ? `Currency pack · ${row.packTier.replace('PACK_', '$').replace(/(\d{2})$/, '.$1')}`
                      : 'VIP subscription'}
                    {row.cashGrantedCents
                      ? ` · ${formatDollars(BigInt(row.cashGrantedCents))} in-game`
                      : ''}
                  </div>
                  {row.refundedAt && row.refundedAmountCents !== null ? (
                    <div className="mt-1 text-xs text-brand-gold">
                      {formatUsdCents(row.refundedAmountCents)} refunded{' '}
                      {formatDate(row.refundedAt)}
                    </div>
                  ) : null}
                </div>
                <div className="flex flex-col items-end gap-1">
                  <span
                    className={cn(
                      'rounded-full px-2 py-0.5 font-mono text-[10px] uppercase tracking-wider',
                      status.tone === 'success' &&
                        'border border-brand-lime/30 bg-brand-lime/10 text-brand-lime',
                      status.tone === 'gold' &&
                        'border border-brand-gold/30 bg-brand-gold/10 text-brand-gold',
                      status.tone === 'muted' && 'border border-border text-brand-textSecondary',
                    )}
                  >
                    {status.text}
                  </span>
                  <span className="font-mono text-xs text-brand-textSecondary">
                    {formatDate(row.createdAt)}
                  </span>
                </div>
              </li>
            );
          })}
        </ul>
      )}
      {nextCursor ? (
        <div className="mt-4">
          <Button
            onClick={loadMore}
            disabled={loadingMore}
            variant="outline"
            className="font-display"
          >
            {loadingMore ? <OrbitLoaderMini /> : 'Load more'}
          </Button>
        </div>
      ) : null}
    </section>
  );
};
