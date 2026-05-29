import type { ApiClient } from '@stockwars/api-client';
import { useCallback, useState } from 'react';
import { CheckoutWebViewModal } from '../components/CheckoutWebViewModal';
import { PurchaseConfirmingOverlay } from '../components/PurchaseConfirmingOverlay';
import { confirmPurchaseAfterCheckout } from './in-app-checkout';
import { siteOrigin } from './site-origin';

type StartArgs =
  | { mode: 'vip'; url: string; sessionId?: string }
  | { mode: 'pack'; url: string; baselineBalanceCents: bigint; sessionId?: string };

type RunResult = 'vip-active' | 'pack-credited' | 'timed-out' | 'canceled' | 'closed';

/**
 * Native in-app checkout. Renders a full-screen WebView modal that
 * hosts the Stripe Checkout URL directly inside the app — the user
 * never sees a system browser sheet or the stockwars.app landing
 * page. The WebView intercepts the Stripe success redirect at the
 * `onShouldStartLoadWithRequest` lifecycle, BEFORE the success URL
 * is fetched, so the user dismisses straight back into the mobile
 * UI.
 *
 * The hook returns `{ start, ui }`:
 *   - `start(args)` → kicks off checkout, returns the outcome.
 *   - `ui` → JSX to mount in the screen; renders the modal +
 *     confirming overlay alongside the rest of the screen.
 */
export function useInAppCheckout(api: ApiClient) {
  const [open, setOpen] = useState(false);
  const [url, setUrl] = useState('');
  const [confirming, setConfirming] = useState<'vip' | 'pack' | null>(null);
  // Promise resolver from the most recent start(); the WebView's
  // onClose hands the outcome to it.
  const [resolver, setResolver] = useState<((outcome: RunResult) => void) | null>(null);
  const [args, setArgs] = useState<StartArgs | null>(null);

  const handleWebViewClose = useCallback(
    async (outcome: 'success' | 'canceled' | 'closed') => {
      setOpen(false);
      if (!args || !resolver) return;
      if (outcome === 'success') {
        // Stripe redirected to the success URL → close WebView and
        // poll /me until the webhook lands.
        setConfirming(args.mode);
        const result = await confirmPurchaseAfterCheckout(
          api,
          args.mode === 'vip'
            ? { mode: 'vip', sessionId: args.sessionId }
            : {
                mode: 'pack',
                baselineBalanceCents: args.baselineBalanceCents,
                sessionId: args.sessionId,
              },
        );
        setConfirming(null);
        resolver(result);
        setResolver(null);
        setArgs(null);
        return;
      }
      // User canceled / dismissed without paying. No polling needed.
      resolver(outcome);
      setResolver(null);
      setArgs(null);
    },
    [api, args, resolver],
  );

  const start = useCallback((next: StartArgs): Promise<RunResult> => {
    setArgs(next);
    setUrl(next.url);
    setOpen(true);
    return new Promise((res) => setResolver(() => res));
  }, []);

  const origin = siteOrigin();
  const ui = (
    <>
      <CheckoutWebViewModal
        visible={open}
        url={url}
        successUrlPrefix={`${origin}/checkout`}
        cancelUrlPrefix={`${origin}/checkout/cancel`}
        onClose={handleWebViewClose}
      />
      <PurchaseConfirmingOverlay visible={confirming !== null} mode={confirming} />
    </>
  );

  return { start, ui };
}
