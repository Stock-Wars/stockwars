'use client';

import posthog from 'posthog-js';
import { PostHogProvider } from 'posthog-js/react';
import { useEffect } from 'react';

/**
 * Phase 6.5: client-side PostHog init. Mounted in `app/layout.tsx`
 * once. We `init()` from inside an effect so SSR never touches the
 * browser-only SDK; before that effect runs the provider still
 * renders children (analytics is fail-open by design).
 *
 * Notable defaults:
 *   - `person_profiles: 'identified_only'` — anonymous visitors
 *     don't burn the free-tier person quota. Only when a Clerk
 *     user signs in (and we call `posthog.identify`) does PostHog
 *     start tracking them as a person.
 *   - `capture_pageview: false` — the App Router doesn't fire the
 *     navigation events the SDK listens for, so we capture pageviews
 *     manually via `<PostHogPageview />`.
 *   - Session replay sampled at 50% — protects the 5k recording/mo
 *     free tier; bump down if quota becomes an issue.
 *   - Input masking on for password / email by default; add
 *     `data-ph-no-capture` to any sensitive UI you don't want
 *     recorded (e.g. admin amount inputs).
 */
export function PHProvider({ children }: { children: React.ReactNode }) {
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const key = process.env.NEXT_PUBLIC_POSTHOG_KEY;
    if (!key) return;
    if (posthog.__loaded) return;
    posthog.init(key, {
      api_host: process.env.NEXT_PUBLIC_POSTHOG_HOST ?? 'https://us.i.posthog.com',
      person_profiles: 'identified_only',
      capture_pageview: false,
      capture_pageleave: true,
      autocapture: {
        // Capture clicks but only on elements we'd actually want to
        // attribute (links, buttons, anything explicitly opted in).
        // Avoids the noise of every random div click landing in the
        // event stream.
        css_selector_allowlist: ['[data-ph-capture]', 'button', 'a'],
      },
      session_recording: {
        maskAllInputs: true,
        maskInputOptions: {
          password: true,
          email: true,
        },
      },
      disable_session_recording: false,
      // Sample rate (50%) lives in the PostHog dashboard now — set
      // it under "Session replay → Sampling" to halve the burn rate
      // on the 5k recordings/mo free plan. The SDK no longer accepts
      // `session_recording_sample_rate` as a typed init option.
      loaded: (ph) => {
        if (process.env.NODE_ENV === 'development') ph.debug();
      },
    });
  }, []);

  return <PostHogProvider client={posthog}>{children}</PostHogProvider>;
}
