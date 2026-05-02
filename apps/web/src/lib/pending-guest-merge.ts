/**
 * Cross-signup-boundary persistence for the guest-merge token.
 *
 * Why localStorage and not a cookie: the api-client uses
 * `credentials: 'omit'` in dev (web on :3000, API on :3001 — cross
 * origin, fetch can't ride a same-site cookie). The cookie set by
 * `mark-pending-guest-merge` survives in the API origin's jar but
 * never makes it back to the API on the next authed fetch. The
 * server-signed token is opaque + short-lived (30 min HMAC TTL),
 * so localStorage is fine — same security as the cookie, just on
 * the client's bookkeeping pile.
 *
 * Survives the Clerk sign-out / sign-up dance because Clerk only
 * scrubs its own session storage, not the rest of the origin's
 * localStorage.
 */

const KEY = 'sw_pending_guest_merge';

export function setPendingGuestMergeToken(token: string): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(KEY, token);
  } catch {
    // Private browsing / quota / disabled — fall through. The
    // server-side cookie is the fallback in that case.
  }
}

export function takePendingGuestMergeToken(): string | null {
  if (typeof window === 'undefined') return null;
  try {
    const v = window.localStorage.getItem(KEY);
    if (!v) return null;
    // Read-then-clear pattern. We don't want to retry forever if the
    // first consume call failed for an application reason (target
    // banned, etc.) — one shot, then forget. Idempotency on the
    // server side handles successful double-consumption.
    window.localStorage.removeItem(KEY);
    return v;
  } catch {
    return null;
  }
}

export function clearPendingGuestMergeToken(): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(KEY);
  } catch {
    // ignore
  }
}
