'use client';

import {
  ONBOARDING_STEP_ORDER,
  type OnboardingStep,
  useOnboarding,
} from '@/components/onboarding/OnboardingProvider';
import { AnimatePresence, motion } from 'framer-motion';
import { ArrowRight, Check, X } from 'lucide-react';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';

/**
 * Floating instruction card that follows the current onboarding
 * target around the page. Replaces the old top-pinned banner — which
 * sat behind the spotlight overlay and read as blurred/disabled
 * (exactly the "skip is unclickable" complaint).
 *
 * Layered ABOVE the spotlight (z-40 > spotlight z-30) so it stays
 * fully bright + clickable. Smart-places below the target rect when
 * there's vertical room, otherwise above. Includes a step counter,
 * the instruction copy, and a prominent Skip button.
 *
 * The card itself is the ONLY interactive UI besides the highlighted
 * target — everything else darkens via the spotlight, which keeps
 * the tour easy to follow without losing the live app underneath.
 */

/**
 * Per-step copy + whether the step requires an explicit OK to
 * advance. OK-button steps stall until the user clicks (handy when
 * the tour is asking them to take a moment — type an amount, look
 * at the chart). The others auto-advance from a real-world action
 * (clicking a stock, a trade success, navigating to /create).
 */
const COPY: Record<OnboardingStep, { title: string; sub: string; okLabel?: string }> = {
  pick: {
    title: 'Pick any stock you want 👇',
    sub: "Every card below is fair game — tap whichever one looks fun and we'll go trade it.",
  },
  'buy-amount': {
    title: 'Type how much to spend',
    sub: 'Anything under $10,000 works. Drop an amount in the box — $50 is a fine starter — then hit OK.',
    okLabel: 'OK, amount set',
  },
  buy: {
    title: 'Now hit the green Buy button',
    sub: 'This spends your cash and gets you some shares.',
  },
  'view-candle': {
    title: "That's your candle 🕯️",
    sub: "You just nudged the market — see the new bar on the chart? That's your trade.",
    okLabel: 'OK, looks good',
  },
  create: {
    title: 'Now create a stock of anything 🚀',
    sub: "Tap CREATE to launch your own — a meme, your friend, an inside joke. It's the move.",
  },
};

const TOOLTIP_WIDTH = 340; // px
const VERTICAL_GAP = 18; // px between target and tooltip
const VIEWPORT_MARGIN = 12; // px from viewport edges

type Placement = 'below' | 'above' | 'right' | 'left';

export function OnboardingTooltip() {
  const { step, stepIndex, totalSteps, skip, advance, complete } = useOnboarding();
  const [rect, setRect] = useState<DOMRect | null>(null);
  const tooltipRef = useRef<HTMLDivElement | null>(null);
  const [tooltipHeight, setTooltipHeight] = useState(160);

  // Measure target rect on step transitions + resize. Crucially NOT
  // on scroll — the user complaint was that "the tutorial scrolls
  // with the user"; that was the scroll-driven re-measure dragging
  // the floating tooltip around. The tooltip locks to its initial
  // viewport position now; the user is never expected to scroll
  // during a step (every target is already in view when its step
  // activates).
  useEffect(() => {
    if (!step) {
      setRect(null);
      return;
    }
    const selector = `[data-tour="${step}"]`;
    let rafId: number | null = null;
    let resolved = false;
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
    // Polling only fires while the rect hasn't resolved (catches
    // late-mounting targets after a route transition or Suspense
    // fallback). Once the target is measured, the poll no-ops.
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
  }, [step]);

  // Re-measure the tooltip's own height after it mounts so the
  // placement math (and the arrow position) reflect the actual
  // rendered size — copy length differs per step.
  // biome-ignore lint/correctness/useExhaustiveDependencies: step is the trigger that re-runs the measurement; the effect body doesn't reference it
  useLayoutEffect(() => {
    if (tooltipRef.current) {
      setTooltipHeight(tooltipRef.current.offsetHeight);
    }
  }, [step]);

  if (!step || !rect) return null;

  // Placement ladder: below → above → right → left. Switching to a
  // side placement when neither vertical option fits keeps the
  // tooltip from overlapping its own target (the original bug —
  // bottom-of-sidebar items like the Create row had the tooltip
  // landing on top of the highlight).
  const viewportH = typeof window === 'undefined' ? 800 : window.innerHeight;
  const viewportW = typeof window === 'undefined' ? 1200 : window.innerWidth;
  const minVertical = tooltipHeight + VERTICAL_GAP + 16;
  const spaceBelow = viewportH - rect.bottom;
  const spaceAbove = rect.top;
  const spaceRight = viewportW - rect.right;
  const spaceLeft = rect.left;
  let placement: Placement;
  if (spaceBelow >= minVertical) placement = 'below';
  else if (spaceAbove >= minVertical) placement = 'above';
  else if (spaceRight >= TOOLTIP_WIDTH + VERTICAL_GAP + 16) placement = 'right';
  else if (spaceLeft >= TOOLTIP_WIDTH + VERTICAL_GAP + 16) placement = 'left';
  else placement = 'below'; // last resort — viewport is too small to dodge

  // Position math per placement. Verticals center horizontally on the
  // target; horizontals center vertically. Always clamp the tooltip
  // inside the viewport.
  let top: number;
  let left: number;
  let arrowLeft = TOOLTIP_WIDTH / 2;
  let arrowTop = tooltipHeight / 2;
  if (placement === 'below' || placement === 'above') {
    top =
      placement === 'below' ? rect.bottom + VERTICAL_GAP : rect.top - tooltipHeight - VERTICAL_GAP;
    const targetCenterX = rect.left + rect.width / 2;
    left = Math.max(
      VIEWPORT_MARGIN,
      Math.min(targetCenterX - TOOLTIP_WIDTH / 2, viewportW - TOOLTIP_WIDTH - VIEWPORT_MARGIN),
    );
    arrowLeft = Math.max(20, Math.min(targetCenterX - left, TOOLTIP_WIDTH - 20));
  } else {
    // Side placement.
    const targetCenterY = rect.top + rect.height / 2;
    top = Math.max(
      VIEWPORT_MARGIN,
      Math.min(targetCenterY - tooltipHeight / 2, viewportH - tooltipHeight - VIEWPORT_MARGIN),
    );
    left =
      placement === 'right' ? rect.right + VERTICAL_GAP : rect.left - TOOLTIP_WIDTH - VERTICAL_GAP;
    arrowTop = Math.max(20, Math.min(targetCenterY - top, tooltipHeight - 20));
  }

  const copy = COPY[step];
  // Compute the next step in the order so the tooltip's OK button
  // can advance unambiguously without each call site hardcoding it.
  const currIdx = ONBOARDING_STEP_ORDER.indexOf(step);
  const nextStep = ONBOARDING_STEP_ORDER[currIdx + 1] ?? null;

  function handleOk() {
    if (nextStep) {
      advance(nextStep);
    } else {
      complete();
    }
  }

  return (
    <AnimatePresence mode="wait">
      <motion.div
        key={step}
        ref={tooltipRef}
        initial={{ opacity: 0, y: placement === 'below' ? -6 : 6 }}
        animate={{ opacity: 1, y: 0 }}
        exit={{ opacity: 0, y: placement === 'below' ? -6 : 6 }}
        transition={{ duration: 0.18, ease: 'easeOut' }}
        style={{
          position: 'fixed',
          top,
          left,
          width: TOOLTIP_WIDTH,
          // z-60: above the spotlight (z-50), which is itself above
          // the sidebar / top bar / bottom tabs. The tooltip has to
          // win every stacking contest so the Skip / OK buttons are
          // always clickable, regardless of which chrome it's
          // hovering near.
          zIndex: 60,
        }}
        className="pointer-events-auto rounded-2xl border border-brand-lime/50 bg-brand-surfaceElev p-4 shadow-2xl"
      >
        <TooltipArrow placement={placement} arrowLeft={arrowLeft} arrowTop={arrowTop} />

        <div className="flex items-start justify-between gap-3">
          <span className="inline-flex items-center gap-1.5 rounded-full border border-brand-lime/40 bg-brand-lime/10 px-2.5 py-1 font-mono text-[10px] uppercase tracking-wider text-brand-lime">
            Step {stepIndex} / {totalSteps}
          </span>
          <button
            type="button"
            onClick={skip}
            aria-label="Skip tutorial"
            className="inline-flex items-center gap-1 rounded-full border border-border bg-brand-midnight px-3 py-1 font-mono text-[10px] uppercase tracking-wider text-brand-textSecondary transition-colors hover:border-brand-textPrimary hover:text-brand-textPrimary"
          >
            <X size={11} strokeWidth={2.5} />
            Skip
          </button>
        </div>
        <h3 className="mt-3 font-display text-base font-bold text-brand-textPrimary">
          {copy.title}
        </h3>
        <p className="mt-1 font-body text-sm text-brand-textSecondary">{copy.sub}</p>
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-wider text-brand-lime">
            <ArrowRight size={11} strokeWidth={2.5} />
            {placementHint(placement)}
          </span>
          {copy.okLabel ? (
            <button
              type="button"
              onClick={handleOk}
              className="inline-flex items-center gap-1.5 rounded-full bg-brand-lime px-3 py-1.5 font-mono text-[11px] uppercase tracking-wider text-brand-midnight transition-transform hover:scale-[1.03]"
            >
              <Check size={12} strokeWidth={2.5} />
              {copy.okLabel}
            </button>
          ) : null}
        </div>
      </motion.div>
    </AnimatePresence>
  );
}

/**
 * Two stacked triangles — outer in the border color, inner in the
 * surface — so the arrow renders with the same border treatment as
 * the card. The rotation flips per placement so the same SVG points
 * at the target from any side.
 */
function TooltipArrow({
  placement,
  arrowLeft,
  arrowTop,
}: {
  placement: Placement;
  arrowLeft: number;
  arrowTop: number;
}) {
  const positionStyle: React.CSSProperties =
    placement === 'below'
      ? { left: arrowLeft - 8, top: -8, width: 16, height: 8, transform: 'rotate(0deg)' }
      : placement === 'above'
        ? {
            left: arrowLeft - 8,
            bottom: -8,
            width: 16,
            height: 8,
            transform: 'rotate(180deg)',
          }
        : placement === 'right'
          ? {
              top: arrowTop - 8,
              left: -8,
              width: 8,
              height: 16,
              transform: 'rotate(-90deg)',
              transformOrigin: '100% 50%',
            }
          : {
              top: arrowTop - 8,
              right: -8,
              width: 8,
              height: 16,
              transform: 'rotate(90deg)',
              transformOrigin: '0% 50%',
            };
  return (
    <span aria-hidden className="pointer-events-none absolute" style={positionStyle}>
      <span
        className="absolute inset-0"
        style={{
          clipPath: 'polygon(50% 0%, 0% 100%, 100% 100%)',
          backgroundColor: 'rgb(196 255 0 / 0.5)',
        }}
      />
      <span
        className="absolute"
        style={{
          top: 1,
          left: 1,
          right: 1,
          bottom: 0,
          clipPath: 'polygon(50% 0%, 0% 100%, 100% 100%)',
          backgroundColor: 'rgb(28 34 56)', // brand-surfaceElev
        }}
      />
    </span>
  );
}

function placementHint(placement: Placement): string {
  switch (placement) {
    case 'below':
      return 'Up there';
    case 'above':
      return 'Down there';
    case 'right':
      return 'Over here';
    case 'left':
      return 'Over there';
  }
}
