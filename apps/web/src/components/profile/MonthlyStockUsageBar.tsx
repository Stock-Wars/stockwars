import type { MonthlyStockUsage } from '@stockwars/api-client';

/**
 * Monthly stock-creation usage indicator. Renders the count, the cap
 * (10 free / 30 VIP), and a horizontal bar. Coloring stays lime until
 * the user crosses 80% of their cap, then warns gold, then turns
 * danger-red at the cap. Designed to be embeddable in both the
 * profile stat row and the stock-creation form sidebar.
 */
export function MonthlyStockUsageBar({
  usage,
  label = 'Stocks this month',
  className,
}: {
  usage: MonthlyStockUsage;
  label?: string;
  className?: string;
}) {
  const { used, limit } = usage;
  const ratio = limit === 0 ? 0 : Math.min(1, used / limit);
  const pct = Math.round(ratio * 100);
  const tone = ratio >= 1 ? 'danger' : ratio >= 0.8 ? 'warn' : 'ok';
  const fillClass =
    tone === 'danger' ? 'bg-brand-down' : tone === 'warn' ? 'bg-brand-gold' : 'bg-brand-lime';

  return (
    <div className={className}>
      <div className="mb-2 flex items-baseline justify-between gap-3">
        <span className="font-mono text-[11px] uppercase tracking-wider text-brand-textSecondary">
          {label}
        </span>
        <span className="font-mono text-sm text-brand-textPrimary">
          {used.toLocaleString('en-US')}
          <span className="text-brand-textSecondary"> / {limit.toLocaleString('en-US')}</span>
        </span>
      </div>
      <div
        className="h-1.5 w-full overflow-hidden rounded-full bg-brand-surfaceElev"
        role="progressbar"
        aria-valuenow={used}
        aria-valuemin={0}
        aria-valuemax={limit}
        aria-label={label}
        tabIndex={-1}
      >
        <div
          className={`h-full ${fillClass} transition-[width] duration-300`}
          style={{ width: `${pct}%` }}
        />
      </div>
    </div>
  );
}
