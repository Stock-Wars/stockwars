'use client';

import { VipFeaturesModal } from '@/components/billing/VipFeaturesModal';
import { useLoadingOverlay } from '@/components/providers/loading-overlay-provider';
import { useAuthedApi } from '@/lib/use-authed-api';
import { type ReactNode, createContext, useCallback, useContext, useState } from 'react';

/**
 * App-wide handle for showing the VIP upgrade modal from anywhere.
 *
 * Most surfaces that gate a VIP feature (clans, PFP upload, stock
 * branding, post-publish edits) need the same conversion flow:
 *   1. Detect the free user trying a locked action.
 *   2. Pop the same value pitch the billing page uses.
 *   3. Hand the buy step off to the existing Stripe-checkout helper.
 *
 * Instead of every page re-importing `VipFeaturesModal` and owning
 * its own open/close + Stripe-redirect glue, the (app) shell mounts
 * a single instance under this provider. Components call
 * `useVipPrompt().show()` and the modal handles the rest.
 *
 * Optional `reason` surfaces in the modal subtitle and in PostHog
 * events later — useful for funneling "which feature triggered the
 * upsell". Treat it as analytics, not a security boundary.
 */

type ShowOptions = {
  reason?: string;
};

type VipPromptContextValue = {
  show: (opts?: ShowOptions) => void;
};

const VipPromptContext = createContext<VipPromptContextValue | null>(null);

export function VipPromptProvider({ children }: { children: ReactNode }) {
  const api = useAuthedApi();
  const overlay = useLoadingOverlay();
  const [open, setOpen] = useState(false);
  const [pending, setPending] = useState<'monthly' | 'yearly' | null>(null);
  const [errorText, setErrorText] = useState<string | null>(null);

  const show = useCallback((_opts?: ShowOptions) => {
    setOpen(true);
    setErrorText(null);
  }, []);

  const onUpgrade = useCallback(
    async (plan: 'monthly' | 'yearly') => {
      setPending(plan);
      setErrorText(null);
      // Surface the global orbit loader during the round-trip to
      // Stripe — the redirect can take a beat on slow networks and
      // the inline "Opening Stripe…" pending state read as dead UI.
      overlay.show();
      try {
        const { url } = await api.startVipCheckout(plan);
        window.location.href = url;
      } catch {
        setErrorText("Couldn't start checkout. Try again.");
        setPending(null);
        overlay.hide();
      }
    },
    [api, overlay],
  );

  return (
    <VipPromptContext.Provider value={{ show }}>
      {children}
      <VipFeaturesModal
        open={open}
        onClose={() => {
          setOpen(false);
          setPending(null);
          setErrorText(null);
        }}
        onUpgrade={onUpgrade}
        pending={pending}
        errorText={errorText}
      />
    </VipPromptContext.Provider>
  );
}

export function useVipPrompt(): VipPromptContextValue {
  const ctx = useContext(VipPromptContext);
  if (!ctx) {
    throw new Error('useVipPrompt must be used inside <VipPromptProvider />');
  }
  return ctx;
}
