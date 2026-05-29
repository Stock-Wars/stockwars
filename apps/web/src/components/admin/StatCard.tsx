import Link from 'next/link';

/**
 * Small read-at-a-glance card used on the /admin index. `tone` lets
 * us color-code stats that imply backlog (pending reports) vs neutral
 * counters (signups today). Optional `href` turns the card into a
 * link to the relevant detail view.
 */
export function StatCard({
  label,
  value,
  tone = 'neutral',
  href,
}: {
  label: string;
  value: string | number;
  tone?: 'neutral' | 'attention' | 'success' | 'danger';
  href?: string;
}): JSX.Element {
  const toneClass =
    tone === 'attention'
      ? 'text-brand-gold'
      : tone === 'success'
        ? 'text-brand-up'
        : tone === 'danger'
          ? 'text-brand-down'
          : 'text-brand-textPrimary';
  const inner = (
    <div className="rounded-xl border border-border bg-brand-surface p-4">
      <div className="font-mono text-[10px] uppercase tracking-wider text-brand-textSecondary">
        {label}
      </div>
      <div className={`mt-1 font-display text-2xl ${toneClass}`}>{value}</div>
      {href ? (
        <div className="mt-2 font-mono text-[10px] uppercase tracking-wider text-brand-textSecondary">
          View →
        </div>
      ) : null}
    </div>
  );
  if (href) {
    return (
      <Link href={href} className="block transition-colors hover:bg-brand-surfaceElev">
        {inner}
      </Link>
    );
  }
  return inner;
}
