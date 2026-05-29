'use client';

import { OrbitLoaderFullScreen } from '@/components/orbit-loader';
import {
  type ReactNode,
  createContext,
  useCallback,
  useContext,
  useMemo,
  useRef,
  useState,
} from 'react';

/**
 * Global "in-flight" loading overlay. Any client component can call
 * `useLoadingOverlay().show()` while an async action is in progress
 * (Stripe checkout redirect, account sign-out, etc.) and the orbit
 * loader covers the whole viewport. Calling `.hide()` removes it.
 *
 * Why this exists: Next.js's `loading.tsx` only fires for React
 * Suspense boundaries during route segment transitions. It does NOT
 * fire for in-page async work like "fetch a Stripe Checkout URL and
 * window.location.href = url". Those flows used to live as inline
 * "Opening Stripe…" button text — which reads as dead UI on slow
 * networks. The overlay turns that wait into the same brand splash
 * the route loader uses, so every loading scenario looks the same.
 *
 * Reference-counted so two parallel calls don't fight: each `.show()`
 * increments a counter, each `.hide()` decrements. The overlay is
 * visible while the count > 0. This also makes it safe to call from
 * Promise.all chains where multiple flows might overlap.
 */

type LoadingOverlayContextValue = {
  show: () => void;
  hide: () => void;
};

const LoadingOverlayContext = createContext<LoadingOverlayContextValue | null>(null);

export function LoadingOverlayProvider({ children }: { children: ReactNode }) {
  const [count, setCount] = useState(0);
  // Ref mirror so show/hide stay stable identity-wise across renders
  // — consumers depend on these in effect deps without re-triggering.
  const countRef = useRef(0);

  const show = useCallback(() => {
    countRef.current += 1;
    setCount(countRef.current);
  }, []);

  const hide = useCallback(() => {
    countRef.current = Math.max(0, countRef.current - 1);
    setCount(countRef.current);
  }, []);

  const value = useMemo(() => ({ show, hide }), [show, hide]);

  return (
    <LoadingOverlayContext.Provider value={value}>
      {children}
      {count > 0 ? <OrbitLoaderFullScreen /> : null}
    </LoadingOverlayContext.Provider>
  );
}

/**
 * Imperative handle. Returns a noop pair when called outside the
 * provider so a missing mount in a leaf test doesn't crash the
 * tree — the worst case is the overlay just doesn't appear.
 */
export function useLoadingOverlay(): LoadingOverlayContextValue {
  const ctx = useContext(LoadingOverlayContext);
  if (!ctx) {
    return { show: () => {}, hide: () => {} };
  }
  return ctx;
}

/**
 * Convenience wrapper: run an async action with the overlay visible
 * for its duration, hide on settle. Handles error paths so a thrown
 * action still tears the overlay down.
 */
export async function withLoadingOverlay<T>(
  overlay: LoadingOverlayContextValue,
  action: () => Promise<T>,
): Promise<T> {
  overlay.show();
  try {
    return await action();
  } finally {
    overlay.hide();
  }
}
