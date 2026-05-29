import { getPostHog } from './posthog.js';

export type TrackEventArgs = {
  /**
   * The User.id (cuid). MUST match the id passed to `posthog.identify()`
   * on the web side so anonymous → identified merges keep one event
   * stream per real user. For pre-auth events (e.g. waitlist signup
   * before any User row exists) prefix with `anon-` and pass an
   * id that's stable for the duration of the funnel.
   */
  userId: string;
  /** snake_case past-tense event name. See Phase 6.5 spec for canon. */
  event: string;
  properties?: Record<string, unknown>;
};

/**
 * Fire an analytics event server-side. No-op when `POSTHOG_API_KEY`
 * isn't set (dev / CI). Never throws — analytics must not be able to
 * fail a request. Don't put PII in `properties`; user identity goes
 * via `identifyUser()` only.
 */
export function trackEvent({ userId, event, properties }: TrackEventArgs): void {
  const ph = getPostHog();
  if (!ph) return;
  ph.capture({
    distinctId: userId,
    event,
    properties: sanitizeProperties(properties),
  });
}

/**
 * Set / update the user's PostHog person properties. Use this for the
 * email, username, and any other identity-bearing traits — not as
 * event properties. Dev fallback (no key) is a no-op.
 */
export function identifyUser(userId: string, traits: Record<string, unknown>): void {
  const ph = getPostHog();
  if (!ph) return;
  ph.identify({ distinctId: userId, properties: sanitizeProperties(traits) });
}

/**
 * PostHog's wire format is JSON. BigInt isn't serializable, but we use
 * BigInt cents everywhere for money — convert to string at the
 * boundary so callsites can pass the values they already have.
 */
function sanitizeProperties(
  input: Record<string, unknown> | undefined,
): Record<string, unknown> | undefined {
  if (!input) return undefined;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(input)) {
    if (typeof v === 'bigint') {
      out[k] = v.toString();
    } else {
      out[k] = v;
    }
  }
  return out;
}
