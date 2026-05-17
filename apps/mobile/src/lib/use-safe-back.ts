import { type Href, useRouter } from 'expo-router';
import { useCallback } from 'react';

/**
 * `router.back()` throws "The action 'GO_BACK' was not handled by
 * any navigator" when there's no screen below the current one in
 * the stack — happens when a screen is mounted as the entry point
 * (deep link, hot reload, full-screen route opened from a tab).
 *
 * This hook returns a stable callback that prefers `router.back()`
 * but transparently falls back to `router.replace(fallback)` when
 * `canGoBack()` is false. Default fallback is `/(tabs)` so chevron
 * taps always land somewhere sensible.
 */
export function useSafeBack(fallback: Href = '/(tabs)') {
  const router = useRouter();
  return useCallback(() => {
    if (router.canGoBack()) {
      router.back();
    } else {
      router.replace(fallback);
    }
  }, [router, fallback]);
}
