'use client';

import { cn } from '@/lib/utils';
import { CURRENCY_PACK_REWARDS, CURRENCY_PACK_TIERS } from '@stockwars/config';
import type { FC } from 'react';

/**
 * Side-by-side value comparison row for the seven currency packs.
 *
 * The number that matters is `cents-of-cash-per-USD` — bigger = more
 * cash for your dollar. We compute it as a normalized ratio and tag
 * the highest one as "Best value." That row also gets a lime
 * highlight so the eye lands on it without scanning seven cells.
 *
 * Lives below the pack grid, above the FAQ-ish copy. Compact: tier
 * label, bonus chip, savings chip, $/M cash. No buttons — clicking
 * anywhere here would be ambiguous, the buy actions live on the
 * cards above.
 */

export const PackComparison: FC<{ className?: string }> = ({ className }) => {
  // cashCents / priceCents — higher = better. Express as in-game $
  // per USD so the number reads naturally ($-of-cash per $-spent).
  const rows = CURRENCY_PACK_TIERS.map((tier) => {
    const r = CURRENCY_PACK_REWARDS[tier];
    const cashPerDollar = Number(r.cashCents) / 100 / (r.priceCents / 100);
    return { tier, reward: r, cashPerDollar };
  });
  const bestRatio = rows.reduce((m, r) => Math.max(m, r.cashPerDollar), 0);

  function formatRatio(n: number): string {
    // Pretty: $5,050 of in-game cash per $1 USD. Trim trailing zeros.
    return `$${Math.round(n).toLocaleString('en-US')}`;
  }

  return (
    <section className={cn('rounded-2xl border border-border bg-brand-surface p-5', className)}>
      <div className="mb-3 flex items-end justify-between">
        <h3 className="font-display text-lg text-brand-textPrimary">Compare packs</h3>
        <span className="font-mono text-[10px] uppercase tracking-wider text-brand-textSecondary">
          In-game $ per USD
        </span>
      </div>
      <ul className="divide-y divide-border">
        {rows.map(({ tier, reward, cashPerDollar }) => {
          const isBest = cashPerDollar === bestRatio;
          return (
            <li
              key={tier}
              className={cn(
                'flex items-center justify-between gap-3 py-3',
                isBest && '-mx-2 rounded-md bg-brand-lime/5 px-2',
              )}
            >
              <div className="flex min-w-0 items-center gap-3">
                <span className="font-display text-sm text-brand-textPrimary">{reward.label}</span>
                {reward.bonusPct > 0 ? (
                  <span className="rounded-full border border-brand-lime/30 bg-brand-lime/10 px-1.5 py-0.5 font-mono text-[9px] uppercase tracking-wider text-brand-lime">
                    +{reward.bonusPct}%
                  </span>
                ) : null}
                {isBest ? (
                  <span className="rounded-full bg-brand-lime px-2 py-0.5 font-mono text-[9px] uppercase tracking-wider text-brand-midnight">
                    Best value
                  </span>
                ) : null}
              </div>
              <div className="text-right">
                <div className="font-mono text-sm font-bold text-brand-textPrimary">
                  {formatRatio(cashPerDollar)}
                </div>
                <div className="font-mono text-[10px] uppercase tracking-wider text-brand-textSecondary">
                  per $1 USD
                </div>
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
};
