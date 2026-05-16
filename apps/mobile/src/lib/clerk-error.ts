import { isClerkAPIResponseError } from '@clerk/clerk-expo';

// Surface the first Clerk validation error to the user. Clerk returns
// structured errors with `longMessage` (user-facing) and `message`
// (developer-facing) — we prefer longMessage but fall back so we
// never render `undefined`.
export function clerkErrorMessage(err: unknown, fallback = 'Something went wrong.'): string {
  if (isClerkAPIResponseError(err)) {
    const first = err.errors[0];
    if (first) return first.longMessage ?? first.message ?? fallback;
  }
  if (err instanceof Error && err.message) return err.message;
  return fallback;
}
