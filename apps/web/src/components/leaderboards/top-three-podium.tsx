'use client';

/**
 * Generic top-3 podium row. Used by all three leaderboards
 * (traders / creators / stocks) — they all need the same gold /
 * silver / bronze treatment for the top 3 entries.
 *
 * Children render whatever metric makes sense for the category;
 * the podium owns the gradient + rank label.
 */
import type { ReactNode } from 'react';

const ACCENTS = [
  // Gold — yellow-warm, brightest of the three.
  'border-brand-gold bg-brand-gold/10 text-brand-gold',
  // Silver — cool/neutral, no design-tokens entry so we lean on
  // brand-textPrimary at low opacity.
  'border-brand-textPrimary/40 bg-brand-textPrimary/5 text-brand-textPrimary',
  // Bronze — copper/amber. Tailwind orange-500 reads distinctly from
  // brand-gold's yellow so 3rd place no longer looks like a dimmer 1st.
  'border-orange-500/60 bg-orange-500/10 text-orange-400',
];

const LABELS = ['1st', '2nd', '3rd'];

export type PodiumEntry = {
  /** Stable React key. */
  key: string;
  /** Title row — username, ticker, etc. */
  title: ReactNode;
  /** Subtitle row — secondary metric. */
  subtitle: ReactNode;
  /** Right-side primary metric — usually the formatted dollar value. */
  primary: ReactNode;
  /**
   * Tiny uppercase label that explains what the primary number IS.
   * Without it the big white number reads as decontextualized — is
   * it net worth? volume? price? Each board sets this explicitly.
   */
  primaryLabel: string;
  /**
   * Optional action slot rendered top-right of each card (e.g. a
   * `<ShareButton />` on the stocks podium). Not every board uses
   * it — the traders + creators podiums skip it because there's
   * no per-row share surface for them yet.
   */
  actions?: ReactNode;
};

export function TopThreePodium({ entries }: { entries: PodiumEntry[] }) {
  if (entries.length === 0) return null;
  return (
    <div className="mb-6 grid gap-3 md:grid-cols-3">
      {entries.slice(0, 3).map((e, i) => (
        <div
          key={e.key}
          className={`relative rounded-2xl border p-4 transition-colors ${ACCENTS[i] ?? ACCENTS[0]}`}
        >
          <div className="flex items-start justify-between gap-2">
            <div className="font-mono text-xs uppercase tracking-wider opacity-80">{LABELS[i]}</div>
            {e.actions ? <div className="flex-shrink-0">{e.actions}</div> : null}
          </div>
          <div className="mt-2 font-display text-lg font-bold text-brand-textPrimary">
            {e.title}
          </div>
          <div className="font-mono text-xs text-brand-textSecondary">{e.subtitle}</div>
          <div className="mt-3 font-mono text-[10px] uppercase tracking-wider text-brand-textSecondary">
            {e.primaryLabel}
          </div>
          <div className="font-mono text-2xl text-brand-textPrimary">{e.primary}</div>
        </div>
      ))}
    </div>
  );
}
