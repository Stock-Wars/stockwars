import type { ApiClient } from '@stockwars/api-client';
import * as WebBrowser from 'expo-web-browser';
import { Platform } from 'react-native';

/**
 * Open a Stripe Checkout URL inside the app. iOS gets a
 * SFSafariViewController in PAGE_SHEET presentation (a sheet
 * attached to the app, not a system-modal full-screen browser);
 * Android gets a brand-tinted Chrome Custom Tab.
 *
 * Returns when the user dismisses the sheet. The caller is
 * responsible for reconciling the post-checkout state — see
 * `runCheckoutFlow` which composes opening + polling so the sheet
 * auto-pops when the webhook lands.
 */
export async function openInAppCheckout(url: string): Promise<void> {
  await WebBrowser.openBrowserAsync(url, {
    presentationStyle:
      Platform.OS === 'ios'
        ? WebBrowser.WebBrowserPresentationStyle.PAGE_SHEET
        : WebBrowser.WebBrowserPresentationStyle.OVER_FULL_SCREEN,
    toolbarColor: '#0A0E1A',
    controlsColor: '#C4FF00',
    enableBarCollapsing: true,
    showInRecents: false,
  });
}

/**
 * Compose `openInAppCheckout` + `confirmPurchaseAfterCheckout` so
 * the poll runs IN PARALLEL with the browser sheet. The instant
 * the Stripe webhook credits the user, the poll calls
 * `WebBrowser.dismissBrowser()` and the sheet pops back to the app
 * — the user never has to manually leave Stripe's success page on
 * the web. If the user bails early (taps Done before the webhook),
 * the poll still runs to completion in the background so the
 * "Confirming…" overlay can stay up until the entitlement settles.
 */
export async function runCheckoutFlow(
  api: ApiClient,
  url: string,
  opts:
    | { mode: 'vip'; maxWaitMs?: number }
    | { mode: 'pack'; baselineBalanceCents: bigint; maxWaitMs?: number },
): Promise<PollResult> {
  // Kick off both halves. `Promise.allSettled` so a thrown browser
  // open doesn't cancel the poll, and vice versa.
  const browserPromise = openInAppCheckout(url);
  const pollPromise = confirmPurchaseAfterCheckout(api, opts);
  const [, pollSettled] = await Promise.allSettled([browserPromise, pollPromise]);
  if (pollSettled.status === 'fulfilled') return pollSettled.value;
  return 'timed-out';
}

type PollResult = 'vip-active' | 'pack-credited' | 'timed-out';

/**
 * After `openInAppCheckout` resolves, poll the server for up to
 * `maxWaitMs` (default 25s) waiting for the purchase webhook to
 * land. Used for both:
 *
 *   - VIP checkout — poll /api/me and resolve once `isVip === true`.
 *   - Currency-pack checkout — pass a `baselineBalanceCents` and
 *     resolve once the cash balance has increased.
 *
 * Returns the outcome so the caller can show a success toast vs.
 * a "still processing — refresh in a minute" fallback.
 */
export async function confirmPurchaseAfterCheckout(
  api: ApiClient,
  opts:
    | { mode: 'vip'; sessionId?: string; maxWaitMs?: number }
    | { mode: 'pack'; baselineBalanceCents: bigint; sessionId?: string; maxWaitMs?: number },
): Promise<PollResult> {
  // 12s ceiling — Stripe webhooks normally land in 1-2s. Past 12s
  // the user is almost certainly looking at a "stuck" overlay, so
  // we hand them off to the "still processing" fallback instead
  // of spinning for half a minute.
  const maxWaitMs = opts.maxWaitMs ?? 12_000;
  const intervalMs = 1000;
  const deadline = Date.now() + maxWaitMs;
  while (Date.now() < deadline) {
    // Prefer the session-result endpoint when we have a sessionId
    // — it returns the exact webhook outcome (pack / vip / pending
    // / unknown) and skips the indirection through /me.
    if (opts.sessionId) {
      try {
        const res = await api.getCheckoutSessionResult(opts.sessionId);
        if (opts.mode === 'vip' && res.kind === 'vip') {
          try {
            await WebBrowser.dismissBrowser();
          } catch {
            /* already dismissed */
          }
          return 'vip-active';
        }
        if (opts.mode === 'pack' && res.kind === 'pack') {
          try {
            await WebBrowser.dismissBrowser();
          } catch {
            /* already dismissed */
          }
          return 'pack-credited';
        }
      } catch (err) {
        console.warn('[stockwars] session-result poll failed', err);
      }
    }
    // Fallback: /me check (works without a sessionId).
    try {
      const me = await api.me();
      if (opts.mode === 'vip') {
        if (me.user.isVip) {
          try {
            await WebBrowser.dismissBrowser();
          } catch {
            /* already dismissed */
          }
          return 'vip-active';
        }
      } else {
        const current = BigInt(me.user.cashBalance);
        if (current > opts.baselineBalanceCents) {
          try {
            await WebBrowser.dismissBrowser();
          } catch {
            /* already dismissed */
          }
          return 'pack-credited';
        }
      }
    } catch (err) {
      console.warn('[stockwars] post-checkout /me poll failed', err);
    }
    await new Promise((r) => setTimeout(r, intervalMs));
  }
  return 'timed-out';
}
