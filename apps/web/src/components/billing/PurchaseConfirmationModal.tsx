'use client';

import { Button } from '@/components/ui/button';
import { DURATIONS, EASES, TRANSITIONS } from '@/lib/motion';
import { formatDollars } from '@stockwars/api-client';
import type { CheckoutSessionResultResponse } from '@stockwars/api-client';
import { AnimatePresence, animate, motion, useMotionValue, useTransform } from 'framer-motion';
import { Sparkles, X } from 'lucide-react';
import { type FC, useEffect } from 'react';

/**
 * Phase 7 follow-on: post-checkout celebration modal.
 *
 * Two flavors driven by `result.kind`:
 *   - `pack` → animated count-up of the in-game cash awarded, with the
 *      pack label, optional cosmetic pill, and a subtle lime border-glow
 *      pulse for the first ~2s.
 *   - `vip`  → "Welcome to VIP" with the plan name + paid-through date.
 *
 * Defense-in-depth note: there's also a bell-notification row written
 * server-side at webhook time, so a user who dismisses the modal too
 * fast OR who lands on /settings/billing without the success param
 * (e.g. closes the tab on Stripe and reopens) still has a record of
 * what happened.
 *
 * Counter animation pattern lifted from `WinShareModal` — `useMotionValue`
 * + `useTransform` ticks numeric state outside React so we don't
 * re-render per frame.
 */

export type PurchaseConfirmationModalProps = {
  result: CheckoutSessionResultResponse;
  onDismiss: () => void;
};

export const PurchaseConfirmationModal: FC<PurchaseConfirmationModalProps> = ({
  result,
  onDismiss,
}) => {
  // Render nothing for the pending / unknown results; the modal only
  // shows for terminal success states. Caller already gates on this,
  // but the early-return is defensive.
  if (result.kind !== 'pack' && result.kind !== 'vip') return null;
  return (
    <AnimatePresence>
      <motion.div
        // biome-ignore lint/a11y/useSemanticElements: react-portal-free dialog pattern (matches WinShareModal)
        role="dialog"
        aria-modal="true"
        aria-label="Purchase confirmation"
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        transition={TRANSITIONS.modal}
        className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm"
      >
        <button
          type="button"
          aria-label="Close confirmation"
          onClick={onDismiss}
          className="absolute inset-0 cursor-default bg-transparent"
        />
        <motion.div
          initial={{ opacity: 0, scale: 0.96, y: 8 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.96, y: 8 }}
          transition={TRANSITIONS.modal}
          className="relative mx-4 w-full max-w-md overflow-hidden rounded-2xl border border-brand-lime bg-brand-surfaceElev shadow-2xl"
        >
          {/* Lime glow pulse on the border for ~2s — opacity + scale on
              an inset ring layer. Uses keyframes inline; we don't need
              a tailwind animation token since this is a one-off celebratory
              effect tied to the modal lifetime. */}
          <motion.span
            aria-hidden
            className="pointer-events-none absolute inset-0 rounded-2xl ring-2 ring-brand-lime"
            initial={{ opacity: 0.8, scale: 1 }}
            animate={{ opacity: [0.8, 0, 0.6, 0], scale: [1, 1.04, 1, 1.04] }}
            transition={{ duration: 2.2, ease: 'easeOut', times: [0, 0.4, 0.7, 1] }}
          />
          <button
            type="button"
            onClick={onDismiss}
            aria-label="Dismiss"
            className="absolute right-3 top-3 z-10 rounded-md p-1.5 text-brand-textSecondary hover:bg-brand-surface hover:text-brand-textPrimary"
          >
            <X className="h-4 w-4" />
          </button>

          <div className="p-7">
            {result.kind === 'pack' ? (
              <PackBody pack={result.pack} />
            ) : (
              <VipBody vip={result.vip} />
            )}
            <div className="mt-6 flex justify-end">
              <Button onClick={onDismiss} className="font-display">
                Sweet
              </Button>
            </div>
          </div>
        </motion.div>
      </motion.div>
    </AnimatePresence>
  );
};

const PackBody: FC<{ pack: Extract<CheckoutSessionResultResponse, { kind: 'pack' }>['pack'] }> = ({
  pack,
}) => {
  // BigInt-safe count-up: tween a number-typed motion value, format
  // each tick via formatDollars(BigInt(...)). The final tick lands
  // exactly on the persisted value so the rendered number matches the
  // server's source of truth.
  const cashTarget = Number(pack.cashGrantedCents);
  const animated = useMotionValue(0);
  const formatted = useTransform(animated, (latest) => formatDollars(BigInt(Math.round(latest))));
  useEffect(() => {
    const controls = animate(animated, cashTarget, {
      duration: DURATIONS.glacial,
      ease: EASES.bouncy,
    });
    return () => controls.stop();
  }, [animated, cashTarget]);

  return (
    <>
      <p className="font-mono text-xs uppercase tracking-wider text-brand-textSecondary">
        Pack purchased
      </p>
      <p className="mt-1 font-display text-2xl text-brand-textPrimary">{pack.label}</p>
      {pack.bonusPct > 0 ? (
        <p className="mt-1 text-sm text-brand-lime">+{pack.bonusPct}% bonus included</p>
      ) : null}

      <p className="mt-6 font-mono text-xs uppercase tracking-wider text-brand-textSecondary">
        In-game cash credited
      </p>
      <motion.p
        aria-label={`${formatDollars(BigInt(pack.cashGrantedCents))} credited`}
        className="font-display text-5xl font-bold text-brand-lime"
      >
        {formatted}
      </motion.p>

      {/* Every paid pack unlocks Bronze (paid path of the prestige
          system). Past purchasers re-buying see the same chip — it's
          accurate either way: their Bronze remains earned. */}
      <motion.div
        initial={{ opacity: 0, scale: 0.7 }}
        animate={{ opacity: 1, scale: 1 }}
        transition={{
          duration: DURATIONS.base,
          ease: EASES.bouncy,
          delay: DURATIONS.glacial * 0.65,
        }}
        className="mt-4 inline-flex items-center gap-2 rounded-full border border-brand-gold/40 bg-brand-gold/10 px-3 py-1 text-sm text-brand-gold"
      >
        <Sparkles size={14} />
        Bronze badge unlocked
      </motion.div>

      <p className="mt-5 text-sm text-brand-textSecondary">Receipt is on its way to your email.</p>
    </>
  );
};

const VipBody: FC<{ vip: Extract<CheckoutSessionResultResponse, { kind: 'vip' }>['vip'] }> = ({
  vip,
}) => {
  const periodEndPretty = new Date(vip.currentPeriodEnd).toLocaleDateString('en-US', {
    month: 'long',
    day: 'numeric',
    year: 'numeric',
  });
  const isYearly = vip.plan === 'VIP_YEARLY';
  const planLabel = isYearly ? 'VIP Yearly' : 'VIP Monthly';
  return (
    <>
      <p className="font-mono text-xs uppercase tracking-wider text-brand-textSecondary">
        Welcome to
      </p>
      <p className="mt-1 font-display text-4xl font-bold text-brand-lime">{planLabel}</p>
      <p className="mt-2 text-sm text-brand-textSecondary">Paid through {periodEndPretty}.</p>

      <ul className="mt-5 space-y-1.5 text-sm text-brand-textPrimary">
        <li>• 1% trade fees instead of 3%</li>
        <li>• 30 stock creations per month (vs 10)</li>
        <li>• Custom branding on stocks you create</li>
        <li>• Lime checkmark on those stocks</li>
        <li>• Custom username color + glow</li>
        <li>• Infinite username changes</li>
        {/* Yearly grants 365 cumulative VIP days at checkout via the
            stripe webhook, so Platinum unlocks immediately. Monthly
            users earn it the long way (1 day per cron tick). */}
        <li>
          {isYearly
            ? '• Silver, Gold, AND Platinum prestige badges — yearly counts as a full 365 days at checkout'
            : '• Silver prestige badge — Gold at 90 days, Platinum at 365'}
        </li>
      </ul>
    </>
  );
};
