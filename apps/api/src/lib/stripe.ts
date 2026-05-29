import Stripe from 'stripe';
import { assertTestMode } from './stripe-mode.js';

/**
 * Phase 7: lazy Stripe client.
 *
 * Returns null when STRIPE_SECRET_KEY is missing — callers (checkout
 * routes, webhook) MUST handle that case so the API can still boot
 * in dev environments without a Stripe configuration. Live-mode
 * lockout runs on first construction (boot already calls
 * assertTestMode but re-checking here protects routes that bypass
 * boot, e.g. tests that mutate env mid-run).
 *
 * apiVersion is pinned — auto-updates would silently change the
 * webhook event shape under us.
 */

let client: Stripe | null = null;

export function getStripe(): Stripe | null {
  if (client) return client;
  const key = process.env.STRIPE_SECRET_KEY;
  if (!key) return null;
  assertTestMode();
  client = new Stripe(key, {
    apiVersion: '2024-11-20.acacia',
    typescript: true,
  });
  return client;
}

/**
 * Test-only injection point. Replacing the cached client lets
 * unit tests run with a stubbed Stripe instance without touching
 * env vars or the lockout machinery.
 */
export function setStripeClientForTesting(stub: Stripe | null): void {
  client = stub;
}
