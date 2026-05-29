'use client';

import { ShareButton } from '@/components/sharing/ShareButton';
import { Button } from '@/components/ui/button';
import { DURATIONS, EASES, TRANSITIONS } from '@/lib/motion';
import { siteOrigin } from '@/lib/site-origin';
import { formatDollars } from '@stockwars/api-client';
import { animate, motion, useMotionValue, useTransform } from 'framer-motion';
import { X } from 'lucide-react';
import { usePostHog } from 'posthog-js/react';
import { useEffect } from 'react';

/**
 * Phase 5: trade-win celebration modal. Fires after a SELL whose
 * realized P&L cleared both thresholds (server flips
 * `winShareEligible: true` in the response). Skippable — not every
 * user wants to brag — but for users who do, this is the highest
 * share-rate moment of the whole product.
 *
 * Modal closes on dismiss OR after a successful share. The parent
 * is responsible for not re-firing it for the same trade.
 */
export function WinShareModal({
  tradeId,
  ticker,
  profitCents,
  onClose,
}: {
  tradeId: string;
  ticker: string;
  /** Signed cents — negative shouldn't normally land here but the
   *  formatter handles it gracefully if a future regression slips in. */
  profitCents: bigint;
  onClose: () => void;
}) {
  const posthog = usePostHog();
  // Esc-to-close. The escape listener attaches on mount and detaches
  // on unmount so we don't accidentally close a future modal.
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        posthog?.capture('win_share_modal_dismissed', {
          trade_id: tradeId,
          dismissed_via: 'close',
        });
        onClose();
      }
    }
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose, posthog, tradeId]);

  // Fire-on-mount: this modal only renders for trades the server
  // marked `winShareEligible`, so each mount is a real impression.
  // Parent guarantees we don't re-mount for the same trade.
  useEffect(() => {
    posthog?.capture('win_share_modal_shown', {
      trade_id: tradeId,
      realized_pnl_cents: profitCents.toString(),
    });
  }, [posthog, tradeId, profitCents]);

  const dismiss = (via: 'maybe_later' | 'close') => {
    posthog?.capture('win_share_modal_dismissed', {
      trade_id: tradeId,
      dismissed_via: via,
    });
    onClose();
  };

  // Runtime origin so the inline OG preview + the link sent to
  // friends both resolve to the right host (localhost:3000 in dev,
  // stockwars.app in prod). Hardcoding either would break the other.
  const origin = siteOrigin();
  const ogUrl = `${origin}/api/og/trade-win?tradeId=${encodeURIComponent(tradeId)}`;
  const stockUrl = `${origin}/s/${encodeURIComponent(ticker)}`;
  const positive = profitCents >= 0n;
  const dollars = formatDollars(profitCents);
  const headline = `${positive ? '+' : ''}${dollars}`;

  // Count up the headline from $0 to the realized P&L over ~800ms when
  // the modal mounts. `useMotionValue` drives a numeric tween outside
  // React state (no re-render per frame) and `useTransform` formats
  // each tick with the same `formatDollars` helper used everywhere
  // else, so the live count + the final value match exactly.
  const countCents = useMotionValue(0);
  const formattedCount = useTransform(countCents, (latest) => {
    const rounded = BigInt(Math.round(latest));
    const sign = rounded >= 0n ? (positive ? '+' : '') : '';
    return `${sign}${formatDollars(rounded)}`;
  });
  useEffect(() => {
    const controls = animate(countCents, Number(profitCents), {
      duration: DURATIONS.glacial,
      ease: EASES.bouncy,
    });
    return () => controls.stop();
  }, [countCents, profitCents]);

  // The HTML <dialog> element would be cleaner per
  // useSemanticElements, but it requires imperative .showModal() +
  // doesn't compose with React-portal-free state. Conventional
  // React modal pattern with role="dialog" is widely tested and
  // accessible — keep it.
  return (
    <motion.div
      // biome-ignore lint/a11y/useSemanticElements: react-portal-free dialog pattern
      role="dialog"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={TRANSITIONS.modal}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm"
      aria-modal="true"
      aria-label="Trade win"
    >
      {/* Backdrop click-to-dismiss is rendered as a real button so
          screen readers + keyboard users can also dismiss. The card
          sits in a sibling layer; clicks on the card don't bubble
          here because they hit the card's stacking context first. */}
      <button
        type="button"
        aria-label="Close share dialog"
        onClick={() => dismiss('close')}
        className="absolute inset-0 cursor-default bg-transparent"
      />
      <motion.div
        initial={{ opacity: 0, scale: 0.96, y: 8 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.96, y: 8 }}
        transition={TRANSITIONS.modal}
        className="relative mx-4 w-full max-w-lg overflow-hidden rounded-2xl border border-border bg-brand-surfaceElev shadow-2xl"
      >
        <button
          type="button"
          onClick={() => dismiss('close')}
          aria-label="Dismiss"
          className="absolute right-3 top-3 z-10 rounded-md p-1.5 text-brand-textSecondary hover:bg-brand-surface hover:text-brand-textPrimary"
        >
          <X className="h-4 w-4" />
        </button>
        {/* OG image preview — same image the share will surface in
            the link card. Renders inline as the celebration visual,
            so users see exactly what their friends will see. We use
            a plain <img> instead of next/image because the OG
            endpoint already returns a one-shot generated PNG with
            its own cache headers — next/image would just add an
            optimization hop on top of that. */}
        <div className="aspect-[1200/630] w-full bg-brand-midnight">
          <img src={ogUrl} alt={`Your ${headline} win on $${ticker}`} className="h-full w-full" />
        </div>
        <div className="p-6">
          <p className="font-mono text-xs uppercase tracking-wider text-brand-textSecondary">
            you made
          </p>
          {/* Count-up celebration: animates from $0 to the final value
              over ~800ms on mount. `aria-label` carries the static
              final value so screen readers don't read every tick. */}
          <motion.p
            aria-label={headline}
            className="mt-1 font-display text-4xl font-bold text-brand-up"
          >
            {formattedCount}
          </motion.p>
          <p className="mt-1 font-mono text-sm text-brand-textSecondary">on ${ticker}</p>

          <p className="mt-5 font-display text-lg text-brand-textPrimary">Share your win?</p>
          <p className="mt-1 text-sm text-brand-textSecondary">
            Big trades are worth a brag — drop a link to your friends.
          </p>

          <div className="mt-4 flex flex-wrap items-center gap-3">
            <ShareButton
              size="lg"
              anchor="left"
              message={{
                context: 'trade_win',
                data: { ticker, profitCents, url: stockUrl },
              }}
            />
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
  );
}
