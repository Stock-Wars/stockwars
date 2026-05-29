/**
 * Phase 7: Stripe live-mode lockout.
 *
 * Until launch readiness is confirmed (LLC formed, terms reviewed),
 * this code MUST NOT process real payments. The server REFUSES to
 * boot if a live Stripe key is configured without the explicit
 * `STRIPE_LIVE_MODE_ENABLED=true` override.
 *
 * `assertTestMode()` is called at boot in server.ts. The exported
 * `inspectStripeMode()` is the pure-input form used by tests and by
 * the webhook/checkout routes that need to know "are we live?"
 * without re-parsing env strings.
 */

export type StripeMode = 'live' | 'test' | 'unconfigured';

export type StripeModeInput = {
  secretKey: string | undefined;
  liveModeEnabledFlag: string | undefined;
};

export type StripeModeReport = {
  mode: StripeMode;
  /** True iff a live key is present AND the override is set. */
  liveAllowed: boolean;
};

export class StripeLiveModeLockoutError extends Error {
  readonly code = 'STRIPE_LIVE_MODE_LOCKOUT';

  constructor() {
    super(
      'STRIPE LIVE KEY DETECTED but STRIPE_LIVE_MODE_ENABLED is not "true". ' +
        'Refusing to start. Set STRIPE_LIVE_MODE_ENABLED=true ONLY when launch-ready.',
    );
    this.name = 'StripeLiveModeLockoutError';
  }
}

export function inspectStripeMode(input: StripeModeInput): StripeModeReport {
  const key = input.secretKey ?? '';
  const isTestKey = key.startsWith('sk_test_');
  const isLiveKey = key.startsWith('sk_live_');
  const liveAllowed = input.liveModeEnabledFlag === 'true';

  if (isLiveKey) {
    return { mode: 'live', liveAllowed };
  }
  if (isTestKey) {
    return { mode: 'test', liveAllowed };
  }
  return { mode: 'unconfigured', liveAllowed };
}

/**
 * Validates the current Stripe configuration and throws if a live key
 * is being used without an explicit launch-ready override. Returns the
 * resolved mode so callers can branch (e.g. log "no key configured —
 * payment routes disabled").
 */
export function assertStripeMode(input: StripeModeInput): StripeModeReport {
  const report = inspectStripeMode(input);
  if (report.mode === 'live' && !report.liveAllowed) {
    throw new StripeLiveModeLockoutError();
  }
  return report;
}

/**
 * Convenience wrapper that reads from `process.env` directly. Use this
 * at boot in server.ts — `assertStripeMode()` is the testable form.
 */
export function assertTestMode(): StripeModeReport {
  return assertStripeMode({
    secretKey: process.env.STRIPE_SECRET_KEY,
    liveModeEnabledFlag: process.env.STRIPE_LIVE_MODE_ENABLED,
  });
}
