import { createHmac, timingSafeEqual } from 'node:crypto';
import { env } from '../config.js';

/**
 * Signed cookie that carries a guest's Postgres User id across the
 * Clerk sign-up boundary so we can auto-merge their data into the
 * fresh account.
 *
 * Why signed: the cookie is set by the server right before we sign
 * the guest's Clerk session out. After Clerk creates a new session
 * + new clerkId, the next authenticated request reads this cookie
 * and merges. Without the HMAC, anyone could craft a cookie
 * pointing at any user id and shovel that user's data into their
 * own account.
 *
 * HMAC key reuse: we sign with `CLERK_SECRET_KEY`. It's already
 * required + rotated separately, so a new SW_SECRET would be a
 * config-surface tax for no security gain. The two purposes
 * (Clerk JWT verification vs our cookie signing) don't overlap —
 * the HMAC output isn't a Clerk artifact and Clerk never sees it.
 */

export const GUEST_MERGE_COOKIE = 'sw_pending_guest_merge';
const TTL_MS = 30 * 60 * 1000; // 30 minutes

type Payload = {
  /** Postgres User.id of the guest whose data should be merged. */
  uid: string;
  /** Issued-at unix ms — the verifier rejects tokens older than TTL_MS. */
  iat: number;
};

function getKey(): Buffer {
  // Falling back to a static dev key keeps `pnpm dev` working before
  // a real Clerk key is wired (Phase 0 scaffold pattern). Production
  // crashes loud at boot if the key is missing — see config.ts.
  const k = env.CLERK_SECRET_KEY ?? 'dev-stockwars-cookie-secret-do-not-use-in-prod';
  return Buffer.from(k, 'utf8');
}

function b64url(buf: Buffer | string): string {
  return Buffer.from(buf).toString('base64url');
}

function fromB64url(s: string): Buffer {
  return Buffer.from(s, 'base64url');
}

/**
 * Produce a `<payload>.<hmac>` value for the guest user id. Both
 * halves base64url-encoded so the cookie is opaque to clients but
 * still single-line and small (~80 bytes for a typical cuid).
 */
export function signGuestMergeMarker(userId: string): string {
  const payload: Payload = { uid: userId, iat: Date.now() };
  const payloadB64 = b64url(JSON.stringify(payload));
  const sig = createHmac('sha256', getKey()).update(payloadB64).digest();
  return `${payloadB64}.${b64url(sig)}`;
}

/**
 * Verify a cookie value and return the carried user id. Rejects:
 *   - malformed (missing `.`, non-JSON payload)
 *   - tampered HMAC (timing-safe compare)
 *   - expired (older than TTL_MS, even if the cookie's own
 *     Max-Age would be longer; defense in depth)
 *
 * Never throws — returns `null` for any reject so callers can
 * cleanly proceed without the merge if the cookie is bad.
 */
export function verifyGuestMergeMarker(raw: string): { userId: string } | null {
  if (!raw) return null;
  const dot = raw.indexOf('.');
  if (dot < 1 || dot >= raw.length - 1) return null;
  const payloadB64 = raw.slice(0, dot);
  const sigB64 = raw.slice(dot + 1);

  const expected = createHmac('sha256', getKey()).update(payloadB64).digest();
  let sigBuf: Buffer;
  try {
    sigBuf = fromB64url(sigB64);
  } catch {
    return null;
  }
  if (sigBuf.length !== expected.length) return null;
  if (!timingSafeEqual(sigBuf, expected)) return null;

  let parsed: Payload;
  try {
    parsed = JSON.parse(fromB64url(payloadB64).toString('utf8')) as Payload;
  } catch {
    return null;
  }
  if (typeof parsed.uid !== 'string' || typeof parsed.iat !== 'number') return null;
  if (Date.now() - parsed.iat > TTL_MS) return null;
  return { userId: parsed.uid };
}

/** Cookie options used by both set + clear. SameSite=Lax is the
 *  right tradeoff: the cookie must survive the post-signup
 *  redirect from Clerk, but doesn't need cross-site requests. */
export function guestMergeCookieAttributes() {
  return {
    httpOnly: true,
    sameSite: 'lax' as const,
    secure: env.NODE_ENV === 'production',
    path: '/',
    maxAge: Math.floor(TTL_MS / 1000),
  };
}
