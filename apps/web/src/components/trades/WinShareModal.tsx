'use client';

import { ShareButton } from '@/components/sharing/ShareButton';
import { Button } from '@/components/ui/button';
import { siteOrigin } from '@/lib/site-origin';
import { formatDollars } from '@stockwars/api-client';
import { X } from 'lucide-react';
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
  // Esc-to-close. The escape listener attaches on mount and detaches
  // on unmount so we don't accidentally close a future modal.
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') onClose();
    }
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);

  // Runtime origin so the inline OG preview + the link sent to
  // friends both resolve to the right host (localhost:3000 in dev,
  // stockwars.app in prod). Hardcoding either would break the other.
  const origin = siteOrigin();
  const ogUrl = `${origin}/api/og/trade-win?tradeId=${encodeURIComponent(tradeId)}`;
  const stockUrl = `${origin}/s/${encodeURIComponent(ticker)}`;
  const positive = profitCents >= 0n;
  const dollars = formatDollars(profitCents);
  const headline = `${positive ? '+' : ''}${dollars}`;

  // The HTML <dialog> element would be cleaner per
  // useSemanticElements, but it requires imperative .showModal() +
  // doesn't compose with React-portal-free state. Conventional
  // React modal pattern with role="dialog" is widely tested and
  // accessible — keep it.
  return (
    <div
      // biome-ignore lint/a11y/useSemanticElements: react-portal-free dialog pattern
      role="dialog"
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
        onClick={onClose}
        className="absolute inset-0 cursor-default bg-transparent"
      />
      <div className="relative mx-4 w-full max-w-lg overflow-hidden rounded-2xl border border-border bg-brand-surfaceElev shadow-2xl">
        <button
          type="button"
          onClick={onClose}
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
          <p className="mt-1 font-display text-4xl font-bold text-brand-up">{headline}</p>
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
              onClick={onClose}
              className="text-brand-textSecondary"
            >
              Maybe later
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}
