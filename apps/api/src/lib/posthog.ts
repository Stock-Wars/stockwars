import { PostHog } from 'posthog-node';

let client: PostHog | null = null;
let warned = false;

/**
 * Phase 6.5: lazy PostHog client. The first caller that finds a key in
 * env materializes the singleton; every subsequent call reuses it.
 * When the key is absent (dev without analytics, CI), this returns
 * `null` and every callsite no-ops — by design, so analytics wiring
 * never crashes a request.
 */
export function getPostHog(): PostHog | null {
  if (!process.env.POSTHOG_API_KEY) {
    if (!warned) {
      // eslint-disable-next-line no-console
      console.log('[posthog] No API key set, analytics disabled');
      warned = true;
    }
    return null;
  }
  if (client) return client;
  client = new PostHog(process.env.POSTHOG_API_KEY, {
    host: process.env.POSTHOG_HOST ?? 'https://us.i.posthog.com',
    flushAt: 20,
    flushInterval: 10_000,
  });
  return client;
}

/**
 * Flush + close the client. Wired into the Fastify graceful shutdown
 * path so events queued in the last 10s window aren't dropped on
 * SIGTERM. Safe to call multiple times.
 */
export async function shutdownPostHog(): Promise<void> {
  if (!client) return;
  await client.shutdown();
  client = null;
}

/**
 * Tests-only: wipe the singleton + warning state so a test that
 * sets/unsets the env var sees the next call materialize freshly.
 */
export function _resetPostHogForTests(): void {
  client = null;
  warned = false;
}
