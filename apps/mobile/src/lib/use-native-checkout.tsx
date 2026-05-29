import type { ApiClient, CurrencyPackTier } from '@stockwars/api-client';
import { ApiError } from '@stockwars/api-client';
import { useStripe } from '@stripe/stripe-react-native';
import { useCallback } from 'react';
import { PurchaseConfirmingOverlay } from '../components/PurchaseConfirmingOverlay';

export type NativeCheckoutOutcome =
  | { kind: 'completed'; product: 'pack' | 'vip' }
  | { kind: 'canceled' }
  | { kind: 'already-vip' }
  | { kind: 'failed'; message: string };

/**
 * Native Stripe PaymentSheet flow. Replaces the WebView-hosted
 * Checkout for both currency packs and VIP. The mobile SDK takes
 * care of card entry, Apple Pay, Google Pay, and 3D Secure — we
 * just hand it the four bootstrap secrets the API returns and call
 * `presentPaymentSheet()`.
 *
 * Returns `{ start, ui }` mirroring the WebView hook so the call
 * sites stay symmetric:
 *   - `start({ kind: 'pack', tier })` or `start({ kind: 'vip', plan })`
 *     → presents the sheet, returns the outcome.
 *   - `ui` → the confirming-overlay mount point.
 */
export function useNativeCheckout(api: ApiClient) {
  const { initPaymentSheet, presentPaymentSheet } = useStripe();

  const start = useCallback(
    async (
      args:
        | { kind: 'pack'; tier: CurrencyPackTier; baselineBalanceCents: bigint }
        | { kind: 'vip'; plan: 'monthly' | 'yearly' },
    ): Promise<NativeCheckoutOutcome> => {
      // Fail fast if the native module isn't available — e.g. when
      // the app is running in Expo Go or a build that pre-dates the
      // `@stripe/stripe-react-native` install. Otherwise the SDK
      // calls hang silently and the user sees an indefinite spinner.
      if (typeof initPaymentSheet !== 'function' || typeof presentPaymentSheet !== 'function') {
        return {
          kind: 'failed',
          message:
            'Payments are unavailable in this build. Update the app (or rebuild with Stripe) and try again.',
        };
      }
      try {
        // 1. Server creates Customer + EphemeralKey + PaymentIntent
        //    (or Subscription with default_incomplete behavior).
        //    Wrap in a hard timeout — without it a hung API hangs
        //    the whole sheet on the spinner for minutes before the
        //    SDK eventually times out internally.
        // The pack and VIP bootstrap shapes differ on which id field
        // they carry (`paymentIntentId` vs `subscriptionId`); we
        // type the local as the union and access the right field
        // per-branch.
        type BootstrapShape = {
          customer: string;
          ephemeralKey: string;
          paymentIntent: string;
          paymentIntentId?: string;
          subscriptionId?: string;
        };
        const bootstrap = await withTimeout<BootstrapShape>(
          (args.kind === 'pack'
            ? api.startCurrencyPackPaymentSheet(args.tier)
            : api.startVipPaymentSheet(args.plan)) as Promise<BootstrapShape>,
          15_000,
          'Bootstrap API timed out',
        );

        // 2. Mount the PaymentSheet with those secrets. Apple Pay /
        //    Google Pay are intentionally OFF until the merchant id
        //    is provisioned in Apple Developer + Google Pay Console
        //    — enabling either one with no merchant id makes
        //    `initPaymentSheet` throw "merchantIdentifier is
        //    required" and breaks the whole sheet. Card entry still
        //    works without them.
        const initRes = await withTimeout(
          initPaymentSheet({
            merchantDisplayName: 'Stock Wars',
            customerId: bootstrap.customer,
            customerEphemeralKeySecret: bootstrap.ephemeralKey,
            paymentIntentClientSecret: bootstrap.paymentIntent,
            allowsDelayedPaymentMethods: false,
            returnURL: 'stockwars://stripe-redirect',
          }),
          10_000,
          'initPaymentSheet timed out',
        );
        if (initRes.error) {
          console.warn('[stockwars] initPaymentSheet failed', initRes.error);
          return { kind: 'failed', message: initRes.error.message };
        }

        // 3. Hand off to the system sheet.
        const presentRes = await presentPaymentSheet();
        if (presentRes.error) {
          if (presentRes.error.code === 'Canceled') {
            return { kind: 'canceled' };
          }
          console.warn('[stockwars] presentPaymentSheet failed', presentRes.error);
          return { kind: 'failed', message: presentRes.error.message };
        }

        // 4. Stripe has confirmed the charge. Await the self-heal
        //    confirm endpoint so the server idempotently writes
        //    the Purchase row + applies the cash grant (or
        //    Subscription upsert + tenure grant) BEFORE we return
        //    "completed" to the caller. We used to fire-and-forget,
        //    which let the alert fire before the credit landed —
        //    if the confirm failed (route 404, network error,
        //    Stripe key drift) the user saw "cash added" but the
        //    balance never moved. Awaiting closes that hole.
        //
        //    Bounded with a 12s timeout so a slow confirm doesn't
        //    hang the UI indefinitely — at 12s Stripe webhooks
        //    typically have landed in prod anyway.
        try {
          await withTimeout(
            confirmAfterPayment(api, args, bootstrap),
            12_000,
            'Confirm endpoint timed out',
          );
        } catch (err) {
          console.warn('[stockwars] native-confirm failed', err);
          const message = err instanceof Error ? err.message : 'Unknown error';
          return {
            kind: 'failed',
            message: `Payment succeeded but the credit didn't land: ${message}. Tap support if your balance doesn't update in a minute.`,
          };
        }
        return { kind: 'completed', product: args.kind };
      } catch (err) {
        if (err instanceof ApiError && err.status === 409) {
          return { kind: 'already-vip' };
        }
        console.warn('[stockwars] native checkout failed', err);
        const message = err instanceof Error ? err.message : 'Unknown error';
        return { kind: 'failed', message };
      }
    },
    [api, initPaymentSheet, presentPaymentSheet],
  );

  // Confirming overlay is unmounted now that we return success
  // immediately after `presentPaymentSheet` resolves. Kept as an
  // empty fragment so call sites can still mount `{checkout.ui}`
  // without conditionals.
  return { start, ui: <PurchaseConfirmingOverlay visible={false} mode={null} /> };
}

async function confirmAfterPayment(
  api: ApiClient,
  args:
    | { kind: 'pack'; tier: CurrencyPackTier; baselineBalanceCents: bigint }
    | { kind: 'vip'; plan: 'monthly' | 'yearly' },
  bootstrap: { paymentIntentId?: string; subscriptionId?: string },
) {
  if (args.kind === 'pack' && bootstrap.paymentIntentId) {
    await api.confirmNativeCheckout({
      kind: 'pack',
      paymentIntentId: bootstrap.paymentIntentId,
      tier: args.tier,
    });
  } else if (args.kind === 'vip' && bootstrap.subscriptionId) {
    await api.confirmNativeCheckout({
      kind: 'vip',
      subscriptionId: bootstrap.subscriptionId,
    });
  }
}

/**
 * Race a promise against a timeout. Used to bound the bootstrap API
 * call AND the SDK's `initPaymentSheet` — both can hang for minutes
 * when the network is flaky or the native module is in a weird
 * state, and a stuck "Connecting…" spinner is the worst UX. Surface
 * a hard error after `ms`; the user retries instead of waiting.
 */
function withTimeout<T>(p: Promise<T>, ms: number, label: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const handle = setTimeout(() => reject(new Error(label)), ms);
    p.then(
      (v) => {
        clearTimeout(handle);
        resolve(v);
      },
      (err) => {
        clearTimeout(handle);
        reject(err);
      },
    );
  });
}
