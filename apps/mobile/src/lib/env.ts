import Constants from 'expo-constants';

const publicEnv = {
  EXPO_PUBLIC_API_URL: process.env.EXPO_PUBLIC_API_URL,
  EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY: process.env.EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY,
  EXPO_PUBLIC_STRIPE_PUBLISHABLE_KEY: process.env.EXPO_PUBLIC_STRIPE_PUBLISHABLE_KEY,
  NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY: process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY,
} as const;

// Pull from EXPO_PUBLIC_* (inlined at build time by Expo) with a
// fallback to app.json's `extra` block so EAS preview builds can ship
// a baked-in value without an .env. Both Clerk and the API client
// boot synchronously off these — fail loud rather than no-op if
// they're missing in dev, so a wrong simulator config doesn't
// silently produce 401s.
function readPublicEnv(key: keyof typeof publicEnv): string | undefined {
  const fromProcess = publicEnv[key];
  if (fromProcess) return fromProcess;
  const fromExtra = (Constants.expoConfig?.extra as Record<string, unknown> | undefined)?.[key];
  return typeof fromExtra === 'string' ? fromExtra : undefined;
}

export const apiBaseUrl = readPublicEnv('EXPO_PUBLIC_API_URL') ?? 'http://localhost:3001';

export const clerkPublishableKey = readPublicEnv('EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY') ?? '';

/**
 * Stripe publishable key for the native PaymentSheet SDK. Falls
 * back to the root `NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY` so a single
 * .env at the monorepo root drives both web + mobile.
 */
export const stripePublishableKey =
  readPublicEnv('EXPO_PUBLIC_STRIPE_PUBLISHABLE_KEY') ??
  readPublicEnv('NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY') ??
  '';

export function requireClerkPublishableKey(): string {
  if (!clerkPublishableKey) {
    throw new Error(
      'EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY is not set. Add it to apps/mobile/.env and restart Metro.',
    );
  }
  return clerkPublishableKey;
}
