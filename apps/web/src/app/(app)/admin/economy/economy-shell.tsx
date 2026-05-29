'use client';

import { AdminGuard } from '@/components/admin/AdminGuard';
import { AdminTabs } from '@/components/admin/AdminTabs';
import { StatCard } from '@/components/admin/StatCard';
import { OrbitLoaderInline } from '@/components/orbit-loader';
import { useAuthedApi } from '@/lib/use-authed-api';
import { type AdminEconomyPayload, formatDollars } from '@stockwars/api-client';
import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';

export const dynamic = 'force-dynamic';

const POLL_INTERVAL_MS = 60_000;

export default function EconomyPage(): JSX.Element {
  return (
    <AdminGuard>
      <Shell />
    </AdminGuard>
  );
}

function Shell(): JSX.Element {
  const api = useAuthedApi();
  const [data, setData] = useState<AdminEconomyPayload | null>(null);
  const [error, setError] = useState<string | null>(null);

  const fetchData = useCallback(async () => {
    try {
      const res = await api.adminGetEconomy();
      setData(res);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load economy.');
    }
  }, [api]);

  useEffect(() => {
    void fetchData();
    const handle = setInterval(() => {
      void fetchData();
    }, POLL_INTERVAL_MS);
    return () => clearInterval(handle);
  }, [fetchData]);

  return (
    <main className="container py-8">
      <h1 className="mb-2 font-display text-2xl text-brand-textPrimary">Economy</h1>
      <p className="mb-6 font-body text-sm text-brand-textSecondary">
        Platform-wide money flow. Auto-refreshes every minute.
      </p>
      <AdminTabs />

      {error ? <p className="mb-4 font-mono text-xs text-brand-down">{error}</p> : null}

      {data ? (
        <>
          <section className="mb-8 grid grid-cols-1 gap-3 md:grid-cols-3">
            <StatCard
              label="Total platform balance"
              value={formatDollars(data.totalBalanceCents, { compact: true })}
              tone="success"
            />
            <StatCard label="Users" value={data.userCount} />
            <StatCard label="Stocks" value={data.stockCount} />
          </section>

          <section className="mb-8 grid grid-cols-2 gap-3 md:grid-cols-4">
            <StatCard
              label="Trades today"
              value={data.tradesToday}
              tone={data.tradesToday > 0 ? 'success' : 'neutral'}
            />
            <StatCard label="Buys today" value={data.buyCount} tone="success" />
            <StatCard label="Sells today" value={data.sellCount} tone="danger" />
            <StatCard
              label="Buy / sell ratio"
              value={
                data.tradesToday === 0
                  ? '—'
                  : `${(data.buyRatio * 100).toFixed(0)}% / ${((1 - data.buyRatio) * 100).toFixed(0)}%`
              }
              tone={
                data.tradesToday === 0 ? 'neutral' : data.buyRatio >= 0.5 ? 'success' : 'danger'
              }
            />
          </section>

          <section className="mb-8 grid grid-cols-1 gap-3 md:grid-cols-2">
            <StatCard
              label="Stocks created per user"
              value={data.stocksCreatedPerUser.toFixed(2)}
              tone="neutral"
            />
            <BuySellBar buyRatio={data.buyRatio} hasTrades={data.tradesToday > 0} />
          </section>

          <section>
            <h2 className="mb-3 font-mono text-[11px] uppercase tracking-wider text-brand-textSecondary">
              Top 10 transactions today (by absolute value)
            </h2>
            {data.topTransactionsToday.length === 0 ? (
              <p className="text-brand-textSecondary">No transactions yet today.</p>
            ) : (
              <div className="overflow-x-auto rounded-md border border-border">
                <table className="w-full text-left">
                  <thead className="bg-brand-surface font-mono text-[10px] uppercase tracking-wider text-brand-textSecondary">
                    <tr>
                      <th className="px-3 py-2">When</th>
                      <th className="px-3 py-2">User</th>
                      <th className="px-3 py-2">Reason</th>
                      <th className="px-3 py-2 text-right">Amount</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.topTransactionsToday.map((t) => {
                      const cents = BigInt(t.amountCents);
                      const negative = cents < 0n;
                      return (
                        <tr key={t.id} className="border-t border-border bg-brand-surface/40">
                          <td className="px-3 py-2 font-mono text-[10px] text-brand-textSecondary">
                            {new Date(t.createdAt).toLocaleString()}
                          </td>
                          <td className="px-3 py-2">
                            <Link
                              href={`/admin/users/${encodeURIComponent(t.userId)}`}
                              className="font-mono text-xs text-brand-lime hover:underline"
                            >
                              @{t.username}
                            </Link>
                          </td>
                          <td className="px-3 py-2 font-mono text-[10px] text-brand-textSecondary">
                            {t.reason}
                          </td>
                          <td
                            className={`px-3 py-2 text-right font-mono text-xs ${
                              negative ? 'text-brand-down' : 'text-brand-up'
                            }`}
                          >
                            {negative ? '-' : '+'}
                            {formatDollars(negative ? -cents : cents)}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </>
      ) : (
        <OrbitLoaderInline />
      )}
    </main>
  );
}

function BuySellBar({
  buyRatio,
  hasTrades,
}: {
  buyRatio: number;
  hasTrades: boolean;
}): JSX.Element {
  const buyPct = Math.round(buyRatio * 100);
  const sellPct = 100 - buyPct;
  return (
    <div className="rounded-xl border border-border bg-brand-surface p-4">
      <div className="font-mono text-[10px] uppercase tracking-wider text-brand-textSecondary">
        Buy / sell mix today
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
          No trades today yet — bar appears once activity starts.
        </p>
      )}
    </div>
  );
}
