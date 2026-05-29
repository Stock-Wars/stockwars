import { type NextRequest, NextResponse } from 'next/server';

const COOKIE_NAME = 'stockwars_referrer';
const ONE_YEAR = 60 * 60 * 24 * 365;

/**
 * Referral landing redirect: stamps a cookie with the referrer's code so the
 * eventual guest-signup call can include it. Deferred payout: the bonus only
 * fires on the new user's first trade (Phase 2).
 *
 * Phase 6.5: route handlers can't capture client-side analytics (no
 * `posthog-js` in Edge/Node runtime), so we defer the
 * `referral_link_clicked` event by appending `?ref_landed=1` to the
 * redirect target. The landing page reads the flag on mount, fires
 * the capture, and uses `history.replaceState` to clean the URL.
 */
export function GET(req: NextRequest, { params }: { params: { code: string } }) {
  const code = params.code
    .replace(/[^A-Z0-9]/gi, '')
    .slice(0, 16)
    .toUpperCase();
  const url = new URL('/', req.url);
  if (code) url.searchParams.set('ref_landed', code);
  const res = NextResponse.redirect(url);
  if (code) {
    res.cookies.set(COOKIE_NAME, code, {
      maxAge: ONE_YEAR,
      path: '/',
      sameSite: 'lax',
    });
  }
  return res;
}
