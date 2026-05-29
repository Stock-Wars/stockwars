'use client';

import {
  type ReactNode,
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react';

/**
 * In-app guided tour state.
 *
 * The tour walks the user through the simplest possible loop —
 * pick a stock, type how much to spend, hit Buy, then create their
 * own stock. The sell path was retired because (a) it added two
 * extra advance gates the new user had no context for, and (b) the
 * point of the tour is to demo the core "you can do this" beats,
 * not the full P&L cycle.
 *
 * Steps:
 *   - `pick`         → land on /markets, "tap a stock"
 *   - `buy-amount`   → on /s/<ticker>, "type how much (under $10K)", OK button
 *   - `buy`          → "hit the green Buy button" (advances on trade success)
 *   - `view-candle`  → "see the candle you just made", OK button
 *   - `create`       → "now create a stock of anything"
 *   - null           → tutorial inactive (completed or skipped)
 *
 * Persisted in localStorage so navigations / refreshes keep the user
 * inside the tour. Auto-starts only via `start()` from the landing
 * page's "Start Trading — No Signup" CTA. SSR-safe: the initial
 * useState is `null`, so crawlers never see tour chrome, and the
 * (app) route group is already noindex/nofollow as a second line
 * of defense for SEO.
 */
export type OnboardingStep = 'pick' | 'buy-amount' | 'buy' | 'view-candle' | 'create';

export const ONBOARDING_STEP_ORDER: OnboardingStep[] = [
  'pick',
  'buy-amount',
  'buy',
  'view-candle',
  'create',
];

type OnboardingContextValue = {
  step: OnboardingStep | null;
  active: boolean;
  /** 1-indexed position of the current step inside ONBOARDING_STEP_ORDER. */
  stepIndex: number;
  totalSteps: number;
  start: () => void;
  /** Move to a specific step. Idempotent + forward-only — calling
   *  `advance('buy')` while already past `buy` is a no-op. */
  advance: (to: OnboardingStep) => void;
  complete: () => void;
  skip: () => void;
};

const OnboardingContext = createContext<OnboardingContextValue | null>(null);

const STORAGE_KEY = 'stockwars:onboarding:step';

function isStep(value: unknown): value is OnboardingStep {
  return typeof value === 'string' && (ONBOARDING_STEP_ORDER as string[]).includes(value);
}

function readStep(): OnboardingStep | null {
  if (typeof window === 'undefined') return null;
  const raw = window.localStorage.getItem(STORAGE_KEY);
  return isStep(raw) ? raw : null;
}

function writeStep(step: OnboardingStep | null) {
  if (typeof window === 'undefined') return;
  if (step === null) window.localStorage.removeItem(STORAGE_KEY);
  else window.localStorage.setItem(STORAGE_KEY, step);
}

export function OnboardingProvider({ children }: { children: ReactNode }) {
  // SSR-safe — first paint always renders as if the tour is inactive,
  // then the client effect below hydrates from localStorage. This
  // avoids a flash of the banner on every page load for non-tour
  // users.
  const [step, setStep] = useState<OnboardingStep | null>(null);
  useEffect(() => {
    setStep(readStep());
  }, []);

  const start = useCallback(() => {
    setStep('pick');
    writeStep('pick');
  }, []);

  const advance = useCallback((to: OnboardingStep) => {
    setStep((curr) => {
      // Forward-only progression so accidental re-fires of an earlier
      // step don't snap the tour back. Matches what every caller
      // wants.
      const currIdx = curr ? ONBOARDING_STEP_ORDER.indexOf(curr) : -1;
      const nextIdx = ONBOARDING_STEP_ORDER.indexOf(to);
      if (currIdx < 0 || nextIdx <= currIdx) return curr;
      writeStep(to);
      return to;
    });
  }, []);

  const complete = useCallback(() => {
    setStep(null);
    writeStep(null);
  }, []);

  const skip = complete;

  const value = useMemo<OnboardingContextValue>(() => {
    const stepIndex = step ? ONBOARDING_STEP_ORDER.indexOf(step) + 1 : 0;
    return {
      step,
      active: step !== null,
      stepIndex,
      totalSteps: ONBOARDING_STEP_ORDER.length,
      start,
      advance,
      complete,
      skip,
    };
  }, [step, start, advance, complete, skip]);

  return <OnboardingContext.Provider value={value}>{children}</OnboardingContext.Provider>;
}

export function useOnboarding(): OnboardingContextValue {
  const ctx = useContext(OnboardingContext);
  if (!ctx) {
    throw new Error('useOnboarding must be used inside <OnboardingProvider />');
  }
  return ctx;
}
