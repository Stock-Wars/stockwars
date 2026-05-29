import { type NextRequest, NextResponse } from 'next/server';

const COOKIE_NAME = 'sw_waitlist_ref';
const THIRTY_DAYS = 60 * 60 * 24 * 30;

/**
 * Pre-launch waitlist referral landing. Stamps a short-lived cookie
 * with the friend's referral code and redirects to / so the visitor
 * sees the waitlist. Cookie is read by the signup form and sent
 * along on submit; the API increments the referrer's positionBumps
 * + referralCount inside the same transaction as the new entry.
 *
 * Distinct from /r/[code] (the in-app, post-launch referral system
 * that pays out money) — different cookie, different DB, different
 * reward mechanic. Never sniff one cookie for the other system.
 *
 * No DB lookup here so we don't leak whether a code is valid; the
 * signup endpoint handles invalid codes by ignoring them.
 */
export function GET(req: NextRequest, { params }: { params: { code: string } }) {
  const code = params.code
    .replace(/[^A-Za-z0-9]/g, '')
    .slice(0, 16)
    .toLowerCase();
  const url = new URL('/', req.url);
  // Phase 6.5: deferred analytics — the route handler can't capture
  // client-side, so the landing page reads `?wl_landed=<code>` on
  // mount, fires `waitlist_referral_landed`, and cleans the URL via
  // `history.replaceState`.
  if (code) url.searchParams.set('wl_landed', code);
  const res = NextResponse.redirect(url);
  if (code) {
    res.cookies.set(COOKIE_NAME, code, {
      maxAge: THIRTY_DAYS,
      path: '/',
      sameSite: 'lax',
    });
  }
  return res;
}
