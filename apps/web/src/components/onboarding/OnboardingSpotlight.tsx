'use client';

import { useOnboarding } from '@/components/onboarding/OnboardingProvider';
import { motion } from 'framer-motion';
import { useEffect, useState } from 'react';

/**
 * Full-screen darkening overlay with a cutout around the current
 * tour step's target element. Sits ABOVE every piece of page chrome
 * — including the sticky sidebar (z-40), top bar (z-30), and the
 * mobile bottom-tab bar (z-30) — so the spotlight + the highlighted
 * target read on top of everything else on the page. The cutout is
 * rendered as four absolutely-positioned darken-quads forming a
 * frame around the target rect.
 *
 * Targets are picked via `[data-tour="<step>"]` attributes on the
 * relevant components:
 *   - `pick`         → the markets grid on /markets
 *   - `buy-amount`   → the trade panel's amount input
 *   - `buy`          → the BUY submit button
 *   - `view-candle`  → the chart panel
 *   - `create`       → the Create nav row in the sidebar (desktop)
 *                       or the center + button in the bottom tabs
 *                       (mobile)
 *
 * No-op when the tour is inactive or the target hasn't mounted.
 * Re-measures on resize + a poll that ONLY fires while the rect is
 * still null (so it catches late-mounting targets but doesn't
 * re-snap the spotlight to a moved-during-scroll position). The
 * scroll listener was retired so the spotlight stays firm on screen
 * — the user's complaint about the tour "scrolling with them" was
 * the scroll-driven re-measure dragging the lit cutout around.
 */
const PAD = 8; // pixels of breathing room around the target rect
const RADIUS = 14;

export function OnboardingSpotlight() {
  const { step, active } = useOnboarding();
  const [rect, setRect] = useState<DOMRect | null>(null);

  useEffect(() => {
    if (!active || !step) {
      setRect(null);
      return;
    }
    const selector = `[data-tour="${step}"]`;
    let rafId: number | null = null;
    let resolved = false;
    /** Always re-measure when called. Used for the initial pass and
     *  the resize handler so the spotlight follows viewport size
     *  changes (browser zoom, sidebar collapse, etc). */
    const measure = () => {
      const el = document.querySelector(selector);
      if (!el) {
        setRect((prev) => (prev === null ? prev : null));
        return;
      }
      const r = el.getBoundingClientRect();
      if (r.width === 0 && r.height === 0) return;
      resolved = true;
      setRect((prev) => {
        if (
          prev &&
          prev.top === r.top &&
          prev.left === r.left &&
          prev.width === r.width &&
          prev.height === r.height
        ) {
          return prev;
        }
        return r;
      });
    };
    /** Polling pass — fires every 500ms ONLY while the target hasn't
     *  resolved yet. Catches late-mounting elements (route
     *  transitions, suspense fallbacks) without continuously
     *  re-measuring during normal scrolling. Once the rect is set,
     *  this pass becomes a no-op for the lifetime of the step. */
    const poll = () => {
      if (resolved) return;
      measure();
    };
    const schedule = () => {
      if (rafId !== null) cancelAnimationFrame(rafId);
      rafId = requestAnimationFrame(() => {
        rafId = null;
        measure();
      });
    };
    measure();
    window.addEventListener('resize', schedule);
    const pollId = window.setInterval(poll, 500);
    return () => {
      window.removeEventListener('resize', schedule);
      window.clearInterval(pollId);
      if (rafId !== null) cancelAnimationFrame(rafId);
    };
  }, [active, step]);

  if (!active || !rect) return null;

  const top = Math.max(0, rect.top - PAD);
  const left = Math.max(0, rect.left - PAD);
  const width = rect.width + PAD * 2;
  const height = rect.height + PAD * 2;
  const right = left + width;
  const bottom = top + height;

  const overlayColor = 'rgba(10, 14, 26, 0.74)';
  const tween = { duration: 0.25, ease: 'easeOut' as const };

  return (
    <div
      aria-hidden
      // Pointer-events-none on the wrapper + each quad so the spotlight
      // never intercepts the click the tour is asking the user to make.
      // The cutout rect itself is, well, a hole — nothing to intercept.
      // z-50: above the sidebar (z-40), top bar (z-30), bottom tabs
      // (z-30). The spotlight has to win every z-stacking contest
      // because the cutout/dim quads need to cover the chrome too —
      // otherwise the chrome paints over the dim and breaks the
      // single-bright-target focus.
      className="pointer-events-none fixed inset-0 z-50"
    >
      {/* Top quad */}
      <motion.div
        initial={false}
        animate={{ height: top }}
        transition={tween}
        style={{ position: 'absolute', top: 0, left: 0, right: 0, backgroundColor: overlayColor }}
      />
      {/* Bottom quad */}
      <motion.div
        initial={false}
        animate={{ top: bottom }}
        transition={tween}
        style={{
          position: 'absolute',
          bottom: 0,
          left: 0,
          right: 0,
          backgroundColor: overlayColor,
        }}
      />
      {/* Left quad */}
      <motion.div
        initial={false}
        animate={{ top, height, width: left }}
        transition={tween}
        style={{ position: 'absolute', left: 0, backgroundColor: overlayColor }}
      />
      {/* Right quad */}
      <motion.div
        initial={false}
        animate={{ top, left: right, height }}
        transition={tween}
        style={{ position: 'absolute', right: 0, backgroundColor: overlayColor }}
      />
      {/* Glow ring around the target. The `create` step gets a
          punchier ring (thicker outline + wider bloom) because it's
          the final beat and the user is being asked to make a real
          decision — not just tap a green button. Earlier steps keep
          the subtler pulse so they don't compete with the chrome. */}
      <motion.div
        initial={false}
        animate={{
          top,
          left,
          width,
          height,
          boxShadow:
            step === 'create'
              ? [
                  '0 0 0 3px rgba(196,255,0,0.85), 0 0 48px rgba(196,255,0,0.7)',
                  '0 0 0 5px rgba(196,255,0,1), 0 0 80px rgba(196,255,0,0.95)',
                  '0 0 0 3px rgba(196,255,0,0.85), 0 0 48px rgba(196,255,0,0.7)',
                ]
              : [
                  '0 0 0 2px rgba(196,255,0,0.7), 0 0 28px rgba(196,255,0,0.5)',
                  '0 0 0 3px rgba(196,255,0,0.9), 0 0 44px rgba(196,255,0,0.65)',
                  '0 0 0 2px rgba(196,255,0,0.7), 0 0 28px rgba(196,255,0,0.5)',
                ],
        }}
        transition={{
          top: tween,
          left: tween,
          width: tween,
          height: tween,
          boxShadow: {
            duration: step === 'create' ? 1.2 : 1.6,
            ease: 'easeInOut',
            repeat: Number.POSITIVE_INFINITY,
          },
        }}
        style={{
          position: 'absolute',
          borderRadius: RADIUS,
        }}
      />
    </div>
  );
}
