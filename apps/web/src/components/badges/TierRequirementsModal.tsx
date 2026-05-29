'use client';

import { Button } from '@/components/ui/button';
import { TRANSITIONS } from '@/lib/motion';
import { cn } from '@/lib/utils';
import type { PrestigeTier, TierProgressResponse } from '@stockwars/api-client';
import { AnimatePresence, motion } from 'framer-motion';
import { Check, X } from 'lucide-react';
import type { FC } from 'react';
import { PrestigeBadge } from './PrestigeBadge';
import { TIER_ACCENTS, TIER_LABELS } from './icons';

/**
 * Modal that explains exactly what it takes to earn a given prestige
 * tier. Opened from the "Requirements" button on each tier card in
 * the showcase + public-profile gallery.
 *
 * Layout:
 *   - Big badge + tier name at the top.
 *   - "Required" card: one hard floor (currently always net worth)
 *     with a progress bar and current vs. target numbers. The lime
 *     check confirms it's met.
 *   - "One of the following" card: every supplemental path. Each
 *     row shows met/unmet via icon. The user only needs ONE.
 *   - Footer: a single "Got it" button. No secondary CTA — the
 *     equip flow lives on the gallery card itself.
 */

export type TierRequirementsModalProps = {
  open: boolean;
  onClose: () => void;
  /** The full progress entry for the tier being shown. Pass null to
   *  keep the modal mounted but hidden (useful when chaining from a
   *  list of tiers — caller flips this to the active row). */
  tierProgress: TierProgressResponse['tiers'][number] | null;
};

export const TierRequirementsModal: FC<TierRequirementsModalProps> = ({
  open,
  onClose,
  tierProgress,
}) => {
  return (
    <AnimatePresence>
      {open && tierProgress ? (
        <motion.div
          // biome-ignore lint/a11y/useSemanticElements: portal-free dialog (matches WinShareModal pattern)
          role="dialog"
          aria-modal="true"
          aria-label={`${TIER_LABELS[tierProgress.tier]} requirements`}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={TRANSITIONS.modal}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm"
        >
          <button
            type="button"
            aria-label="Close"
            onClick={onClose}
            className="absolute inset-0 cursor-default bg-transparent"
          />
          <motion.div
            initial={{ opacity: 0, scale: 0.96, y: 8 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 8 }}
            transition={TRANSITIONS.modal}
            className="relative w-full max-w-md overflow-hidden rounded-2xl border border-border bg-brand-surfaceElev shadow-2xl"
          >
            <RequirementsBody progress={tierProgress} onClose={onClose} />
          </motion.div>
        </motion.div>
      ) : null}
    </AnimatePresence>
  );
};

const RequirementsBody: FC<{
  progress: TierProgressResponse['tiers'][number];
  onClose: () => void;
}> = ({ progress, onClose }) => {
  const accent = TIER_ACCENTS[progress.tier];
  const label = TIER_LABELS[progress.tier];

  return (
    <>
      <div className="flex items-start justify-between border-b border-border bg-brand-surface px-6 py-5">
        <div className="flex items-center gap-3">
          <span className={progress.owned ? '' : 'opacity-40 grayscale'}>
            <PrestigeBadge tier={progress.tier} size="large" />
          </span>
          <div>
            <p className="font-mono text-[10px] uppercase tracking-wider text-brand-textSecondary">
              Requirements
            </p>
            <h2 className="font-display text-2xl font-bold" style={{ color: accent }}>
              {label}
            </h2>
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Dismiss"
          className="rounded-md p-1.5 text-brand-textSecondary hover:bg-brand-midnight hover:text-brand-textPrimary"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <div className="space-y-5 px-6 py-5">
        {/* Required floor */}
        <section>
          <div className="mb-2 flex items-center justify-between">
            <h3 className="font-display text-xs uppercase tracking-wider text-brand-lime">
              Required
            </h3>
            <RequirementStatus met={progress.required.met} />
          </div>
          <p className="text-sm font-medium text-brand-textPrimary">{progress.required.label}</p>
          {progress.required.current && progress.required.target ? (
            <>
              <div className="mt-2 flex items-baseline justify-between font-mono text-xs">
                <span
                  className={progress.required.met ? 'text-brand-up' : 'text-brand-textPrimary'}
                >
                  {progress.required.current}
                </span>
                <span className="text-brand-textSecondary">/ {progress.required.target}</span>
              </div>
              <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-brand-midnight">
                <div
                  className="h-full rounded-full transition-all"
                  style={{
                    width: `${Math.min(100, Math.max(0, progress.required.progress))}%`,
                    backgroundColor: progress.required.met ? '#34D399' : accent,
                  }}
                />
              </div>
            </>
          ) : null}
        </section>

        {/* anyOf paths — only shown when the tier has supplemental
            requirements. Mythic has none (transfer-based), so we hide
            the section entirely there. */}
        {progress.anyOf.length > 0 ? (
          <section>
            <h3 className="mb-2 font-display text-xs uppercase tracking-wider text-brand-lime">
              One of the following
            </h3>
            <ul className="space-y-2">
              {progress.anyOf.map((cond) => (
                <li
                  key={cond.label}
                  className={cn(
                    'flex items-start gap-3 rounded-xl border px-3 py-2.5 text-sm',
                    cond.met
                      ? 'border-brand-up/30 bg-brand-up/5 text-brand-textPrimary'
                      : 'border-border bg-brand-midnight text-brand-textSecondary',
                  )}
                >
                  <span
                    className={cn(
                      'mt-0.5 flex h-4 w-4 flex-shrink-0 items-center justify-center rounded-full',
                      cond.met ? 'bg-brand-up text-brand-midnight' : 'bg-border text-transparent',
                    )}
                    aria-hidden="true"
                  >
                    {cond.met ? <Check className="h-3 w-3" strokeWidth={3} /> : null}
                  </span>
                  <span>{cond.label}</span>
                </li>
              ))}
            </ul>
          </section>
        ) : null}

        {progress.owned ? (
          <p className="rounded-xl border border-brand-up/30 bg-brand-up/5 px-3 py-2 text-sm text-brand-up">
            You've earned this tier. The criteria above are kept here as a record of what it took.
          </p>
        ) : null}
      </div>

      <div className="flex items-center justify-end border-t border-border bg-brand-surface px-6 py-4">
        <Button variant="outline" onClick={onClose} className="font-display">
          Got it
        </Button>
      </div>
    </>
  );
};

const RequirementStatus: FC<{ met: boolean }> = ({ met }) =>
  met ? (
    <span className="inline-flex items-center gap-1 rounded-full bg-brand-up/15 px-2 py-0.5 font-mono text-[10px] uppercase tracking-wider text-brand-up">
      <Check className="h-3 w-3" strokeWidth={3} />
      Met
    </span>
  ) : (
    <span className="rounded-full bg-brand-midnight px-2 py-0.5 font-mono text-[10px] uppercase tracking-wider text-brand-textSecondary">
      Not met
    </span>
  );

// keeping the unused PrestigeTier import callable for tooling in
// case future callers want to construct a fake progress entry from
// just a tier — not used in this file directly today.
export type _PrestigeTier = PrestigeTier;
