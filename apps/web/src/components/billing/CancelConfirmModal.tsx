'use client';

import { Button } from '@/components/ui/button';
import { TRANSITIONS } from '@/lib/motion';
import { AnimatePresence, motion } from 'framer-motion';
import { AlertCircle, X } from 'lucide-react';
import type { FC } from 'react';
import { VIP_FEATURES } from './vip-features';

/**
 * Confirmation step that fires when an active VIP clicks Cancel.
 * Surfaces the perks they're about to lose and lets them either
 * confirm or back out — standard retention UX. Importantly, the
 * Cancel button on this modal performs the cancel in ONE click, and
 * the original Cancel button on the billing card is also one click
 * away from billing itself — total clicks to cancel: two (this is
 * still at-or-below FTC Click-to-Cancel's "as easy as signup" bar,
 * since checkout itself is one click → Stripe).
 *
 * Pricing context is intentionally NOT surfaced here — the message
 * is about value lost, not money the user is "saving" by staying.
 * That keeps this on the right side of dark-pattern territory.
 */

export type CancelConfirmModalProps = {
  open: boolean;
  /** Pretty date string of the current period end ("January 5, 2027"). */
  periodEndPretty: string;
  /** When true, the confirm button shows the in-flight state and
   *  blocks repeat clicks. */
  pending: boolean;
  onConfirm: () => void;
  onClose: () => void;
};

export const CancelConfirmModal: FC<CancelConfirmModalProps> = ({
  open,
  periodEndPretty,
  pending,
  onConfirm,
  onClose,
}) => {
  return (
    <AnimatePresence>
      {open ? (
        <motion.div
          // biome-ignore lint/a11y/useSemanticElements: portal-free dialog (matches VipFeaturesModal pattern)
          role="dialog"
          aria-modal="true"
          aria-label="Confirm cancellation"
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
            className="relative w-full max-w-lg overflow-hidden rounded-2xl border border-border bg-brand-surfaceElev shadow-2xl"
          >
            <div className="flex items-start justify-between border-b border-border bg-brand-surface px-6 py-4">
              <div className="flex items-center gap-2">
                <AlertCircle className="text-brand-gold" size={20} strokeWidth={2.25} />
                <h2 className="font-display text-xl font-bold text-brand-textPrimary">
                  Cancel VIP?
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
            <div className="space-y-4 px-6 py-5">
              <p className="text-sm text-brand-textPrimary">
                You'll keep your VIP perks until{' '}
                <span className="font-display text-brand-lime">{periodEndPretty}</span>. After that
                date, these turn off:
              </p>
              {/* Same canonical perk list rendered by the VIP upsell
                  modal — what you see when buying matches what you
                  lose when canceling. */}
              <ul className="space-y-1.5">
                {VIP_FEATURES.map((perk) => (
                  <li
                    key={perk.title}
                    className="flex items-start gap-2 text-sm text-brand-textSecondary"
                  >
                    <span className="mt-1 inline-block h-1 w-1 shrink-0 rounded-full bg-brand-gold" />
                    {perk.title}
                  </li>
                ))}
              </ul>
              <p className="rounded-lg border border-border bg-brand-surface px-3 py-2 text-xs text-brand-textSecondary">
                Stocks you've already verified keep their lime checkmark, and any custom branding
                you set stays on them — VIP only gates new edits.
              </p>
            </div>
            <div className="flex flex-wrap items-center justify-end gap-3 border-t border-border bg-brand-surface px-6 py-4">
              <Button
                type="button"
                variant="ghost"
                onClick={onClose}
                disabled={pending}
                className="font-display"
              >
                Keep VIP
              </Button>
              <Button
                type="button"
                variant="destructive"
                onClick={onConfirm}
                disabled={pending}
                className="font-display"
              >
                {pending ? 'Canceling…' : 'Cancel VIP'}
              </Button>
            </div>
          </motion.div>
        </motion.div>
      ) : null}
    </AnimatePresence>
  );
};
