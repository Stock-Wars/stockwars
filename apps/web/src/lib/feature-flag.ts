'use client';

import { usePostHog } from 'posthog-js/react';

/**
 * Browser-side feature flag check. Returns `false` until the SDK
 * has loaded the flag definitions (so the "off" path is the safe
 * default during cold start) and when analytics is disabled in dev.
 *
 * Don't put any flags here yet — flags are configured in the
 * PostHog dashboard and consumed via this hook on demand.
 */
export function useFeatureFlag(key: string): boolean {
  const ph = usePostHog();
  return ph?.isFeatureEnabled(key) ?? false;
}
