import { getPostHog } from './posthog.js';

/**
 * Server-side flag evaluation. PostHog's `isFeatureEnabled` is async
 * (it may need to fetch flag definitions); this helper centralizes
 * the missing-key fallback so callers don't have to. Returns `false`
 * when analytics is disabled or when the flag isn't defined — the
 * "off" path must always be safe.
 */
export async function isFeatureEnabled(key: string, userId: string): Promise<boolean> {
  const ph = getPostHog();
  if (!ph) return false;
  const result = await ph.isFeatureEnabled(key, userId);
  return result ?? false;
}
