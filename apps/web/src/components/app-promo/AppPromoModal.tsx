'use client';

import { Button } from '@/components/ui/button';
import { AnimatePresence, motion } from 'framer-motion';
import { Smartphone, X } from 'lucide-react';
import { usePostHog } from 'posthog-js/react';
import { useEffect } from 'react';

/**
 * Interstitial "get the app" modal fired at high-intent moments —
 * just after a user's first trade, first stock created, or first
 * appearance on a leaderboard. The provider (`AppPromoProvider`)
 * gates each `reason` to fire at most once per browser.
 *
 * Mirrors the existing portal-free dialog pattern from
 * `WelcomeStockModal` / `WinShareModal` so visual rhythm + a11y
 * affordances are consistent across all our celebration moments.
 */

export type AppPromoReason = 'first_trade' | 'first_stock' | 'leaderboard_appearance';

const COPY: Record<AppPromoReason, { eyebrow: string; headline: string; sub: string }> = {
  first_trade: {
    eyebrow: 'First trade made',
    headline: "You're going to want this on your phone.",
    sub: 'Push alerts when your stocks move, one-tap trades, faster charts. Get the app.',
  },
  first_stock: {
    eyebrow: 'First stock created',
    headline: "You're going to want this on your phone.",
    sub: "Your stock is live — get pinged the second someone trades it. It's instant on the app.",
  },
  leaderboard_appearance: {
    eyebrow: 'You hit the leaderboard',
    headline: "You're going to want this on your phone.",
    sub: 'Stay on top of your rank and defend the position. Get the app.',
  },
};

export function AppPromoModal({
  reason,
  storeUrl,
  onClose,
}: {
  reason: AppPromoReason;
  storeUrl: string;
  onClose: () => void;
}) {
  const posthog = usePostHog();
  const copy = COPY[reason];

  // Esc-to-close — matches WinShareModal / WelcomeStockModal patterns
  // so keyboard users get the same affordance across all modals.
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        posthog?.capture('app_promo_modal_dismissed', { reason, via: 'esc' });
        onClose();
      }
    }
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [reason, posthog, onClose]);

  const dismiss = (via: 'close' | 'maybe_later') => {
    posthog?.capture('app_promo_modal_dismissed', { reason, via });
    onClose();
  };

  return (
    <AnimatePresence>
      <motion.div
        // biome-ignore lint/a11y/useSemanticElements: react-portal-free dialog pattern (matches WinShareModal)
        role="dialog"
        aria-modal="true"
        aria-label="Get the Stock Wars app"
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        transition={{ duration: 0.2 }}
        className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm"
      >
        <button
          type="button"
          aria-label="Close"
          onClick={() => dismiss('close')}
          className="absolute inset-0 cursor-default bg-transparent"
        />
        <motion.div
          initial={{ opacity: 0, scale: 0.94, y: 12 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.96, y: 8 }}
          transition={{ duration: 0.25, ease: [0.2, 0.8, 0.2, 1] }}
          className="relative z-10 w-full max-w-md overflow-hidden rounded-2xl border border-brand-lime/30 bg-brand-surfaceElev shadow-2xl"
        >
          <button
            type="button"
            onClick={() => dismiss('close')}
            aria-label="Dismiss"
            className="absolute right-3 top-3 z-10 inline-flex h-9 w-9 items-center justify-center rounded-full text-brand-textSecondary hover:bg-brand-surface hover:text-brand-textPrimary"
          >
            <X size={18} />
          </button>
          <div className="p-6 md:p-8">
            <div className="flex items-center gap-2">
              <Smartphone className="h-5 w-5 text-brand-lime" />
              <span className="font-mono text-xs uppercase tracking-[0.2em] text-brand-lime">
                {copy.eyebrow}
              </span>
            </div>
            <h2 className="mt-3 font-display text-2xl font-bold leading-tight text-brand-textPrimary md:text-3xl">
              {copy.headline}
            </h2>
            <p className="mt-2 font-body text-sm text-brand-textSecondary">{copy.sub}</p>
            <div className="mt-6 flex flex-wrap items-center gap-3">
              <Button asChild size="lg">
                <a
                  href={storeUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={() =>
                    posthog?.capture('app_promo_clicked', { surface: 'modal', reason })
                  }
                >
                  Get the app
                </a>
              </Button>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => dismiss('maybe_later')}
                className="text-brand-textSecondary"
              >
                Maybe later
              </Button>
            </div>
          </div>
        </motion.div>
      </motion.div>
    </AnimatePresence>
  );
}
