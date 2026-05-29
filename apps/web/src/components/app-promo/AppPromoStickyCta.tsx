'use client';

import { AnimatePresence, motion } from 'framer-motion';
import { ArrowRight, X } from 'lucide-react';
import { usePostHog } from 'posthog-js/react';
import { useEffect, useState } from 'react';

/**
 * Bottom-pinned mobile CTA that appears once the user has scrolled
 * past ~2 viewport heights. The threshold is chosen because anything
 * less interrupts the first-screen reading; anything more misses the
 * window where casual browsers bounce.
 *
 * `bottom-20` reserves space for the (app)-group bottom tab bar; on
 * marketing pages that don't render tabs the gap is harmless. Hidden
 * on `md:` and up — same desktop suppression as the top banner.
 *
 * We listen to scroll with `passive: true` to avoid blocking the
 * compositor. State only flips once per mount (`shown` is sticky
 * after threshold) so the CTA doesn't strobe with every scrollY.
 */
export function AppPromoStickyCta({
  storeUrl,
  onDismiss,
  forceVisible = false,
}: {
  storeUrl: string;
  onDismiss: () => void;
  /** Bypass the scroll + mobile gates (used by the `?promo=1` preview). */
  forceVisible?: boolean;
}) {
  const posthog = usePostHog();
  const [shown, setShown] = useState(false);

  useEffect(() => {
    if (forceVisible) {
      setShown(true);
      return;
    }
    if (typeof window === 'undefined') return;
    function check() {
      // 2x viewport scrolled — generous enough to reach past the
      // first fold on the landing page or one full stock detail
      // screen before the CTA appears.
      if (window.scrollY > window.innerHeight * 2) {
        setShown(true);
        window.removeEventListener('scroll', check);
      }
    }
    window.addEventListener('scroll', check, { passive: true });
    check();
    return () => window.removeEventListener('scroll', check);
  }, [forceVisible]);

  useEffect(() => {
    if (shown) posthog?.capture('app_promo_shown', { surface: 'sticky_cta' });
  }, [shown, posthog]);

  return (
    <AnimatePresence>
      {shown ? (
        <motion.div
          key="sticky-cta"
          initial={{ y: 80, opacity: 0 }}
          animate={{ y: 0, opacity: 1 }}
          exit={{ y: 80, opacity: 0 }}
          transition={{ type: 'spring', stiffness: 400, damping: 32 }}
          className={`fixed inset-x-3 bottom-20 z-40 flex items-center gap-2 rounded-2xl border border-brand-lime/40 bg-brand-surfaceElev px-3 py-3 shadow-2xl ${
            forceVisible ? '' : 'md:hidden'
          }`}
          style={{ boxShadow: '0 0 0 1px rgba(196, 255, 0, 0.18), 0 10px 30px rgba(0,0,0,0.45)' }}
        >
          <a
            href={storeUrl}
            target="_blank"
            rel="noopener noreferrer"
            onClick={() => posthog?.capture('app_promo_clicked', { surface: 'sticky_cta' })}
            className="flex flex-1 items-center justify-between gap-3 text-sm text-brand-textPrimary"
          >
            <span className="font-display font-semibold">Trading is way better on the app</span>
            <ArrowRight className="h-4 w-4 text-brand-lime" />
          </a>
          <button
            type="button"
            onClick={onDismiss}
            aria-label="Dismiss app download CTA"
            className="inline-flex h-7 w-7 items-center justify-center rounded-full text-brand-textSecondary hover:bg-brand-surface hover:text-brand-textPrimary"
          >
            <X className="h-4 w-4" />
          </button>
        </motion.div>
      ) : null}
    </AnimatePresence>
  );
}
