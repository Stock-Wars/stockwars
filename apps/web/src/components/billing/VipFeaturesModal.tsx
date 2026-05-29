'use client';

import { Button } from '@/components/ui/button';
import { TRANSITIONS } from '@/lib/motion';
import {
  VIP_INTRO_MONTHS,
  VIP_INTRO_PRICE_USD_MONTHLY,
  VIP_PRICE_USD_ANNUAL,
  VIP_PRICE_USD_MONTHLY,
} from '@stockwars/config';
import { AnimatePresence, motion } from 'framer-motion';
import { CheckCircle2, Sparkles, X } from 'lucide-react';
import type { FC } from 'react';
import { VIP_FEATURES } from './vip-features';

/**
 * VIP feature spotlight. The pricing buttons live HERE, not on the
 * outer billing card — the user has to engage with the value pitch
 * before the dollars are on screen. Standard "value, then price"
 * upsell pattern.
 *
 * Two flavors driven by `onUpgrade`:
 *   - Provided  → upsell mode. Both subscribe buttons render in the
 *                  footer with the yearly-saves-33% / Platinum-at-
 *                  checkout caption.
 *   - Omitted   → review mode. Existing subscribers open the modal
 *                  to remind themselves what they're paying for; no
 *                  buy buttons appear.
 *
 * One row per perk: lucide icon in a tinted square, title, one-line
 * explanation. The Trophy row carries the yearly-grants-365 callout.
 */

export type VipFeaturesModalProps = {
  open: boolean;
  onClose: () => void;
  /** When provided, the modal becomes the buy surface. Omit on the
   *  active-VIP "review my perks" path. */
  onUpgrade?: (plan: 'monthly' | 'yearly') => void;
  /** Mirrors the parent's pending state so the right button shows
   *  "Opening Stripe…" without double-clicks. */
  pending?: 'monthly' | 'yearly' | 'cancel' | 'resume' | null;
  /** Surface the upgrade error inline rather than letting the card
   *  underneath own it (the modal covers the card). */
  errorText?: string | null;
};

export const VipFeaturesModal: FC<VipFeaturesModalProps> = ({
  open,
  onClose,
  onUpgrade,
  pending,
  errorText,
}) => {
  return (
    <AnimatePresence>
      {open ? (
        <motion.div
          // biome-ignore lint/a11y/useSemanticElements: portal-free dialog (matches WinShareModal pattern)
          role="dialog"
          aria-modal="true"
          aria-label="VIP features"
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
            className="relative w-full max-w-lg overflow-hidden rounded-2xl border border-brand-lime/40 bg-brand-surfaceElev shadow-2xl"
          >
            <div className="flex items-start justify-between border-b border-border bg-brand-surface px-6 py-4">
              <div>
                <p className="font-mono text-[10px] uppercase tracking-wider text-brand-textSecondary">
                  Stock Wars
                </p>
                <h2 className="font-display text-2xl font-bold text-brand-lime">
                  Everything VIP unlocks
                </h2>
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
            <ul className="max-h-[65vh] divide-y divide-border overflow-y-auto stockwars-scroll">
              {VIP_FEATURES.map((f) => (
                <li key={f.title} className="flex items-start gap-4 px-6 py-4">
                  <span className="mt-0.5 flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-lg bg-brand-lime/10 text-brand-lime">
                    <f.icon size={18} strokeWidth={2} />
                  </span>
                  <div className="min-w-0">
                    <div className="font-display text-sm font-semibold text-brand-textPrimary">
                      {f.title}
                    </div>
                    <p className="mt-0.5 text-sm text-brand-textSecondary">{f.description}</p>
                  </div>
                </li>
              ))}
            </ul>
            {/* Footer — review mode just dismisses; upsell mode
                puts the price buttons inline so the value-then-
                price flow lands on the same screen. */}
            {onUpgrade ? (
              <div className="space-y-3 border-t border-border bg-brand-surface px-6 py-4">
                {errorText ? <p className="text-xs text-brand-down">{errorText}</p> : null}
                {/* Intro-price banner. Surfaced ABOVE the buy buttons
                    so the headline price the user actually sees on
                    the monthly button matches the marketing claim,
                    and the steady-state rate is disclosed in the
                    same field of view (compliance: never hide the
                    rollover price). The lime gradient + sparkle
                    icon makes the discount badge pop without
                    crossing into "loud sales banner" territory. */}
                <div className="relative flex items-stretch gap-3 overflow-hidden rounded-xl border-2 border-brand-lime bg-gradient-to-r from-brand-lime/15 via-brand-lime/10 to-brand-lime/5 p-3 shadow-[0_0_20px_-8px_rgba(196,255,0,0.35)]">
                  <div className="absolute inset-y-0 -left-2 w-1 bg-brand-lime" aria-hidden />
                  <div className="flex flex-shrink-0 items-center">
                    <div className="flex flex-col items-center justify-center rounded-lg bg-brand-lime px-3 py-1.5 text-brand-midnight shadow-lg">
                      <span className="font-display text-lg font-extrabold leading-none">
                        {Math.round(
                          ((VIP_PRICE_USD_MONTHLY - VIP_INTRO_PRICE_USD_MONTHLY) /
                            VIP_PRICE_USD_MONTHLY) *
                            100,
                        )}
                        %
                      </span>
                      <span className="font-mono text-[9px] font-bold uppercase tracking-wider leading-none mt-0.5">
                        off
                      </span>
                    </div>
                  </div>
                  <div className="flex min-w-0 flex-col justify-center">
                    <div className="flex items-center gap-1.5">
                      <Sparkles size={12} strokeWidth={2.5} className="text-brand-lime" />
                      <span className="font-display text-sm font-bold text-brand-textPrimary">
                        Limited-time intro
                      </span>
                    </div>
                    <p className="mt-0.5 text-xs text-brand-textPrimary">
                      <span className="font-display text-brand-lime">
                        ${VIP_INTRO_PRICE_USD_MONTHLY.toFixed(2)}/mo
                      </span>{' '}
                      for {VIP_INTRO_MONTHS} months, then ${VIP_PRICE_USD_MONTHLY.toFixed(2)}/mo.
                      Cancel anytime.
                    </p>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-3">
                  <Button
                    onClick={() => onUpgrade('monthly')}
                    disabled={pending != null}
                    className="font-display"
                  >
                    {pending === 'monthly'
                      ? 'Opening Stripe…'
                      : `$${VIP_INTRO_PRICE_USD_MONTHLY.toFixed(2)}/mo`}
                  </Button>
                  <Button
                    onClick={() => onUpgrade('yearly')}
                    disabled={pending != null}
                    variant="outline"
                    className="font-display"
                  >
                    {pending === 'yearly'
                      ? 'Opening Stripe…'
                      : `$${VIP_PRICE_USD_ANNUAL.toFixed(2)}/yr`}
                  </Button>
                  <button
                    type="button"
                    onClick={onClose}
                    className="ml-auto font-mono text-xs uppercase tracking-wider text-brand-textSecondary hover:text-brand-textPrimary"
                  >
                    Maybe later
                  </button>
                </div>
                <p className="font-mono text-[10px] uppercase tracking-wider text-brand-lime">
                  Yearly: ~$
                  {(VIP_PRICE_USD_ANNUAL / 12).toFixed(2)}/mo equivalent · Platinum at checkout
                </p>
              </div>
            ) : (
              <div className="flex items-center justify-end gap-3 border-t border-border bg-brand-surface px-6 py-4">
                <Button variant="outline" onClick={onClose} className="font-display">
                  Close
                </Button>
              </div>
            )}
          </motion.div>
        </motion.div>
      ) : null}
    </AnimatePresence>
  );
};
