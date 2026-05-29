'use client';

import { AdminGuard } from '@/components/admin/AdminGuard';
import { AdminTabs } from '@/components/admin/AdminTabs';
import { ResolveReportModal } from '@/components/admin/ResolveReportModal';
import { WriteOnly } from '@/components/admin/admin-role-context';
import { OrbitLoaderMini } from '@/components/orbit-loader';
import { Button } from '@/components/ui/button';
import { useAuthedApi } from '@/lib/use-authed-api';
import type {
  ReportListItem,
  ReportReason,
  ReportStatus,
  ReportTargetType,
} from '@stockwars/api-client';
import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';

export const dynamic = 'force-dynamic';

const STATUS_OPTIONS: ReportStatus[] = ['PENDING', 'APPROVED', 'REJECTED', 'DUPLICATE'];
const REASON_OPTIONS: ReportReason[] = [
  'HATE_SPEECH',
  'SEXUAL_CONTENT',
  'TARGETED_HARASSMENT',
  'REAL_PERSON_NONFAMOUS',
  'SPAM',
  'OTHER',
];
const TARGET_OPTIONS: ReportTargetType[] = ['STOCK', 'COMMENT', 'USER'];

export default function ReportsPage(): JSX.Element {
  return (
    <AdminGuard>
      <Shell />
    </AdminGuard>
  );
}

function Shell(): JSX.Element {
  const api = useAuthedApi();
  const [reports, setReports] = useState<ReportListItem[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [statusFilter, setStatusFilter] = useState<ReportStatus | ''>('PENDING');
  const [targetFilter, setTargetFilter] = useState<ReportTargetType | ''>('');
  const [reasonFilter, setReasonFilter] = useState<ReportReason | ''>('');

  const [modalReport, setModalReport] = useState<ReportListItem | null>(null);

  const load = useCallback(
    async (mode: 'initial' | 'more') => {
      setLoading(true);
      try {
        const res = await api.adminListReports({
          status: statusFilter || undefined,
          targetType: targetFilter || undefined,
          reason: reasonFilter || undefined,
          cursor: mode === 'more' ? (cursor ?? undefined) : undefined,
          limit: 50,
        });
        setReports((prev) => (mode === 'initial' ? res.reports : [...prev, ...res.reports]));
        setCursor(res.nextCursor);
        setError(null);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Failed to load reports.');
      } finally {
        setLoading(false);
      }
    },
    [api, cursor, statusFilter, targetFilter, reasonFilter],
  );

  // Refetch on filter change. cursor reset is implicit (we pass mode='initial').
  // biome-ignore lint/correctness/useExhaustiveDependencies: the filters are intentional refetch triggers; load reads the latest filters via closure
  useEffect(() => {
    void load('initial');
  }, [statusFilter, targetFilter, reasonFilter]);

  const onResolved = (reportId: string, status: ReportStatus) => {
    setReports((prev) => prev.map((r) => (r.id === reportId ? { ...r, status } : r)));
    // If filtering on PENDING, resolved rows fall out of the list — refetch
    // for an honest snapshot. Cheap (single page).
    if (statusFilter === 'PENDING') void load('initial');
  };

  return (
    <main className="container py-8">
      <h1 className="mb-2 font-display text-2xl text-brand-textPrimary">Moderation</h1>
      <p className="mb-6 font-body text-sm text-brand-textSecondary">
        Resolve incoming reports. Approve + take action in a single round-trip.
      </p>
      <AdminTabs />

      <div className="mb-4 flex flex-wrap gap-2">
        <FilterSelect
          label="Status"
          value={statusFilter}
          onChange={(v) => setStatusFilter(v as ReportStatus | '')}
          options={STATUS_OPTIONS}
        />
        <FilterSelect
          label="Target"
          value={targetFilter}
          onChange={(v) => setTargetFilter(v as ReportTargetType | '')}
          options={TARGET_OPTIONS}
        />
        <FilterSelect
          label="Reason"
          value={reasonFilter}
          onChange={(v) => setReasonFilter(v as ReportReason | '')}
          options={REASON_OPTIONS}
        />
      </div>

      {error ? <p className="mb-3 text-brand-down">{error}</p> : null}

      {reports.length === 0 && !loading ? (
        <p className="text-brand-textSecondary">No reports match the current filters.</p>
      ) : null}

      <ul className="space-y-3">
        {reports.map((r) => (
          <ReportRow key={r.id} report={r} onClickResolve={() => setModalReport(r)} />
        ))}
      </ul>

      {cursor ? (
        <div className="mt-4 text-center">
          <Button type="button" variant="outline" onClick={() => load('more')} disabled={loading}>
            {loading ? <OrbitLoaderMini /> : 'Load more'}
          </Button>
        </div>
      ) : null}

      <ResolveReportModal
        report={modalReport}
        open={modalReport !== null}
        onClose={() => setModalReport(null)}
        onResolved={onResolved}
      />
    </main>
  );
}

function FilterSelect<T extends string>({
  label,
  value,
  onChange,
  options,
}: {
  label: string;
  value: T | '';
  onChange: (v: T | '') => void;
  options: readonly T[];
}): JSX.Element {
  return (
    <label className="flex items-center gap-2 font-mono text-[10px] uppercase tracking-wider text-brand-textSecondary">
      {label}
      <select
        value={value}
        onChange={(e) => onChange(e.target.value as T | '')}
        className="rounded-md border border-border bg-brand-surface px-2 py-1 font-body text-xs text-brand-textPrimary"
      >
        <option value="">— any —</option>
        {options.map((o) => (
          <option key={o} value={o}>
            {o}
          </option>
        ))}
      </select>
    </label>
  );
}

function ReportRow({
  report,
  onClickResolve,
}: {
  report: ReportListItem;
  onClickResolve: () => void;
}): JSX.Element {
  return (
    <li className="rounded-md border border-border bg-brand-surface p-3">
      <div className="flex flex-wrap items-center gap-2 font-mono text-[10px] uppercase tracking-wider">
        <span
          className={`rounded-full px-2 py-0.5 ${
            report.status === 'PENDING'
              ? 'bg-brand-gold/20 text-brand-gold'
              : report.status === 'APPROVED'
                ? 'bg-brand-down/20 text-brand-down'
                : 'bg-brand-surfaceElev text-brand-textSecondary'
          }`}
        >
          {report.status}
        </span>
        <span className="rounded-full bg-brand-surfaceElev px-2 py-0.5 text-brand-textSecondary">
          {report.targetType}
        </span>
        <span className="rounded-full bg-brand-surfaceElev px-2 py-0.5 text-brand-textSecondary">
          {report.reason}
        </span>
        <span className="text-brand-textSecondary">{relativeTime(report.createdAt)}</span>
        <span className="ml-auto text-brand-textSecondary">
          @{report.reporter?.username ?? 'system'}
        </span>
      </div>

      <div className="mt-2">
        <TargetPreview report={report} />
      </div>

      {report.detail ? (
        <p className="mt-2 whitespace-pre-wrap break-words font-body text-sm text-brand-textSecondary">
          {report.detail}
        </p>
      ) : null}

      {report.status !== 'PENDING' ? (
        <p className="mt-2 font-mono text-[10px] uppercase tracking-wider text-brand-textSecondary">
          {report.resolution ? `resolution: ${report.resolution}` : 'no note'}
          {report.reviewedAt ? ` · ${relativeTime(report.reviewedAt)}` : ''}
        </p>
      ) : (
        <WriteOnly>
          <div className="mt-3 flex justify-end">
            <Button type="button" size="sm" onClick={onClickResolve}>
              Resolve
            </Button>
          </div>
        </WriteOnly>
      )}
    </li>
  );
}

function TargetPreview({ report }: { report: ReportListItem }): JSX.Element {
  const t = report.target;
  if (t.kind === 'stock') {
    // Force-deleted stocks have a `_DEL_<id>` sentinel ticker now;
    // the report queue should still show the human-readable original
    // so an admin reviewing an old report can recognize what they're
    // looking at. Removed stocks aren't linkable (the public URL
    // 404s), so render as plain text with strike-through.
    if (t.forceDeletedAt) {
      return (
        <span className="font-body text-sm text-brand-textSecondary line-through">
          ${t.ticker} — {t.displayName} (already removed)
        </span>
      );
    }
    return (
      <Link
        href={`/s/${encodeURIComponent(t.ticker)}`}
        target="_blank"
        rel="noopener noreferrer"
        className="font-body text-sm text-brand-lime hover:underline"
      >
        ${t.ticker} — {t.displayName} ↗
      </Link>
    );
  }
  if (t.kind === 'comment') {
    return (
      <div>
        <div className="font-mono text-[10px] uppercase tracking-wider text-brand-textSecondary">
          comment by @{t.username} on{' '}
          <Link
            href={`/s/${encodeURIComponent(t.stockTicker)}`}
            target="_blank"
            rel="noopener noreferrer"
            className="text-brand-lime hover:underline"
          >
            ${t.stockTicker}
          </Link>
          {t.deletedAt ? ' (deleted)' : ''}
        </div>
        <p className="mt-1 whitespace-pre-wrap break-words font-body text-sm text-brand-textPrimary">
          {t.body}
        </p>
      </div>
    );
  }
  if (t.kind === 'user') {
    return (
      <Link
        href={`/admin/users/${encodeURIComponent(report.targetId)}`}
        className="font-body text-sm text-brand-lime hover:underline"
      >
        @{t.username}
        {t.isBanned ? ' (banned)' : ''} →
      </Link>
    );
  }
  return (
    <span className="font-mono text-xs text-brand-textSecondary">
      {report.targetType.toLowerCase()} {report.targetId} (no longer exists)
    </span>
  );
}

function relativeTime(iso: string): string {
  const ms = Date.now() - new Date(iso).getTime();
  if (ms < 60_000) return 'just now';
  if (ms < 3_600_000) return `${Math.floor(ms / 60_000)}m ago`;
  if (ms < 86_400_000) return `${Math.floor(ms / 3_600_000)}h ago`;
  return new Date(iso).toLocaleString();
}
