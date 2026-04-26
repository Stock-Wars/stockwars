import { type ClerkClient, createClerkClient } from '@clerk/backend';
import { clerkEnabled, env } from '../config.js';

let cached: ClerkClient | null = null;
let override: ClerkClient | null = null;

/**
 * Returns a memoized Clerk Backend SDK client. Throws if Clerk env isn't
 * configured — call `clerkEnabled` first when running in scaffold mode.
 *
 * Tests can use {@link setClerkClientForTesting} to inject a fake instead of
 * hitting the real Clerk API.
 */
export function getClerkClient(): ClerkClient {
  if (override) return override;
  if (!clerkEnabled) {
    throw new Error('Clerk is not configured: set CLERK_SECRET_KEY and CLERK_PUBLISHABLE_KEY');
  }
  if (cached) return cached;
  cached = createClerkClient({
    secretKey: env.CLERK_SECRET_KEY,
    publishableKey: env.CLERK_PUBLISHABLE_KEY,
  });
  return cached;
}

export function setClerkClientForTesting(client: ClerkClient | null): void {
  override = client;
}
