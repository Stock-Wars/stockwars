'use client';

import { formatDollars } from '@stockwars/api-client';

/**
 * Lightweight inline-SVG balance chart for the admin user-detail page.
 * No chart library — the data is small (≤ 200 points) and the visual
 * intent is "did this account's balance trend up or down" rather than
 * a precise trading chart. Tooltip on hover shows the post-transaction
 * balance + reason.
 *
 * Points come from `Transaction.balanceAfterCents` so the sparkline
 * tracks every credit/debit including admin adjustments — the most
 * honest view of the account's trajectory.
 */
type Point = {
  id: string;
  amountCents: string;
  balanceAfterCents: string;
  reason: string;
  createdAt: string;
};

const W = 720;
const H = 140;
const PAD_X = 8;
const PAD_Y = 14;

export function BalanceSparkline({ points }: { points: readonly Point[] }): JSX.Element {
  if (points.length < 2) {
    // One-point case: just show the value, the chart shape is meaningless.
    const only = points[0];
    return (
      <div className="rounded-md border border-border bg-brand-surface p-4">
        <p className="font-mono text-xs text-brand-textSecondary">
          Single transaction so far —{' '}
          <span className="text-brand-textPrimary">
            {only ? formatDollars(only.balanceAfterCents) : '—'}
          </span>
        </p>
      </div>
    );
  }

  const values = points.map((p) => Number(BigInt(p.balanceAfterCents)) / 100);
  const minV = Math.min(...values);
  const maxV = Math.max(...values);
  const span = Math.max(1, maxV - minV);
  const stepX = (W - 2 * PAD_X) / (points.length - 1);
  const yFor = (v: number) => H - PAD_Y - ((v - minV) / span) * (H - 2 * PAD_Y);

  const linePath = points
    .map((_, i) => {
      const x = PAD_X + i * stepX;
      const y = yFor(values[i] ?? minV);
      return `${i === 0 ? 'M' : 'L'} ${x.toFixed(2)} ${y.toFixed(2)}`;
    })
    .join(' ');

  // Trend tone: lime if it's net up, danger if net down. Compares
  // first vs last (not min/max) so a v-shaped recovery still reads
  // "up".
  const first = values[0] ?? 0;
  const last = values[values.length - 1] ?? 0;
  const stroke = last >= first ? '#C4FF00' : '#F87171';

  const firstAt = points[0]?.createdAt;
  const lastAt = points[points.length - 1]?.createdAt;

  return (
    <div className="rounded-md border border-border bg-brand-surface p-4">
      <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2 font-mono text-[10px] uppercase tracking-wider text-brand-textSecondary">
        <span>
          {firstAt ? new Date(firstAt).toLocaleString() : ''} →{' '}
          {lastAt ? new Date(lastAt).toLocaleString() : ''}
        </span>
        <span className="text-brand-textPrimary">
          {formatDollars(BigInt(Math.round(minV * 100)))} —{' '}
          {formatDollars(BigInt(Math.round(maxV * 100)))}
        </span>
      </div>
      <svg
        viewBox={`0 0 ${W} ${H}`}
        preserveAspectRatio="none"
        className="h-32 w-full"
        role="img"
        aria-label="Balance history sparkline"
      >
        <title>Balance history</title>
        <path d={linePath} fill="none" stroke={stroke} strokeWidth={1.5} />
      </svg>
    </div>
  );
}
