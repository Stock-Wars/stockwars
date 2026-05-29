'use client';

import { AdminGuard } from '@/components/admin/AdminGuard';
import { AdminTabs } from '@/components/admin/AdminTabs';
import { StatCard } from '@/components/admin/StatCard';
import { OrbitLoaderInline } from '@/components/orbit-loader';
import { useAuthedApi } from '@/lib/use-authed-api';
import type { AdminFeedEvent, AdminStatsPayload } from '@stockwars/api-client';
import { useCallback, useEffect, useState } from 'react';

export const dynamic = 'force-dynamic';

const POLL_INTERVAL_MS = 15_000;

export default function AdminIndexPage(): JSX.Element {
  return (
    <AdminGuard>
      <Shell />
    </AdminGuard>
  );
}

function Shell(): JSX.Element {
  const api = useAuthedApi();
  const [stats, setStats] = useState<AdminStatsPayload | null>(null);
  const [error, setError] = useState<string | null>(null);

  const fetchStats = useCallback(async () => {
    try {
      const res = await api.adminGetStats();
      setStats(res);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load stats.');
    }
  }, [api]);

  useEffect(() => {
    void fetchStats();
    const handle = setInterval(() => {
      void fetchStats();
    }, POLL_INTERVAL_MS);
    return () => clearInterval(handle);
  }, [fetchStats]);

  return (
    <main className="container py-8">
      <h1 className="mb-2 font-display text-2xl text-brand-textPrimary">Moderation</h1>
      <p className="mb-6 font-body text-sm text-brand-textSecondary">
        Live operational view. Auto-refreshes every 15s. Detailed analytics live in PostHog.
      </p>
      <AdminTabs />

      {error ? (
        <p className="mb-4 font-mono text-xs text-brand-down">Error loading stats: {error}</p>
      ) : null}

      {stats ? (
        <>
          <section className="mb-8 grid grid-cols-2 gap-3 md:grid-cols-4">
            <StatCard
              label="Active · 5m"
              value={stats.active5m}
              tone={stats.active5m > 0 ? 'success' : 'neutral'}
            />
            <StatCard
              label="Pending reports"
              value={stats.pendingReports}
              tone={stats.pendingReports > 0 ? 'attention' : 'neutral'}
              href="/admin/reports"
            />
            <StatCard
              label="On probation"
              value={stats.probationaryUsers}
              tone={stats.probationaryUsers > 0 ? 'attention' : 'neutral'}
            />
            <StatCard
              label="Active bans"
              value={stats.activeBans}
              tone={stats.activeBans > 0 ? 'danger' : 'neutral'}
            />
            <StatCard label="Stocks today" value={stats.stocksCreatedToday} />
            <StatCard label="Trades today" value={stats.tradesToday} />
            <StatCard label="Signups today" value={stats.signupsToday} />
            <StatCard label="Signups this week" value={stats.signupsThisWeek} />
          </section>

          <section>
            <h2 className="mb-3 font-mono text-[11px] uppercase tracking-wider text-brand-textSecondary">
              Recent activity
            </h2>
            <FeedList events={stats.recentEvents} />
          </section>
        </>
      ) : (
        <OrbitLoaderInline />
      )}
    </main>
  );
}

function FeedList({ events }: { events: AdminFeedEvent[] }): JSX.Element {
  if (events.length === 0)
    return <p className="text-brand-textSecondary">No recent events. Quiet day.</p>;
  return (
    <ul className="space-y-2">
      {events.map((e) => (
        <li
          key={e.id}
          className="flex flex-wrap items-center gap-3 rounded-md border border-border bg-brand-surface px-3 py-2 font-mono text-xs"
        >
          <span className="text-brand-textSecondary">{relativeTime(e.at)}</span>
          <span
            className={`rounded-full px-2 py-0.5 text-[10px] uppercase ${kindBadgeClass(e.kind)}`}
          >
            {e.kind.replace(/_/g, ' ')}
          </span>
          <span className="break-words text-brand-textPrimary">{e.summary}</span>
        </li>
      ))}
    </ul>
  );
}

function kindBadgeClass(kind: AdminFeedEvent['kind']): string {
  switch (kind) {
    case 'report_pending':
      return 'bg-brand-gold/20 text-brand-gold';
    case 'strike_issued':
      return 'bg-brand-down/20 text-brand-down';
    case 'force_delete_stock':
    case 'force_rename_stock':
      return 'bg-brand-down/20 text-brand-down';
    case 'adjust_balance':
      return 'bg-brand-lime/20 text-brand-lime';
    default:
      return 'bg-brand-surfaceElev text-brand-textSecondary';
  }
}

function relativeTime(iso: string): string {
  const ms = Date.now() - new Date(iso).getTime();
  if (ms < 60_000) return 'just now';
  if (ms < 3_600_000) return `${Math.floor(ms / 60_000)}m ago`;
  if (ms < 86_400_000) return `${Math.floor(ms / 3_600_000)}h ago`;
  return new Date(iso).toLocaleString();
}
