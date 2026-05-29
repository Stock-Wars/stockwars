import { NextResponse } from 'next/server';

/**
 * Apple App Site Association — the file iOS fetches before allowing
 * a Universal Link to open in an installed app instead of Safari.
 * Without this, tapping a `https://stockwars.app/s/CASOA` link inside
 * iMessage / Instagram / WhatsApp opens the web page; with it,
 * iOS routes the tap to the Stock Wars app and the app handles the
 * route via Expo Router's built-in linking.
 *
 * Apple specifically requires:
 *   - Path: exactly `/.well-known/apple-app-site-association`
 *   - Content-Type: `application/json` (NOT octet-stream, NOT text)
 *   - No redirects (a 301/302 disqualifies the domain)
 *   - Served over HTTPS
 *
 * Vercel + a Next.js route handler satisfy all four. We deliberately
 * don't put this in `public/` because Vercel's filesystem CDN
 * occasionally serves static `.well-known/` files with a generic
 * mime; a route handler with an explicit Content-Type header is the
 * supported pattern for AASA.
 *
 * The team ID prefix on the appID is required by Apple — when
 * provisioning is set up, drop the team ID into `IOS_APPLE_TEAM_ID`
 * and the file picks it up. Until then we serve a placeholder so
 * the route exists; Apple will reject the AASA but the file is
 * structurally correct and the deploy works.
 */
export const runtime = 'nodejs';
export const dynamic = 'force-static';
// AASA files SHOULD be cached aggressively — Apple's swcd downloads
// them at app install time and again opportunistically; flagging
// this as static lets Vercel's CDN cache it indefinitely.
export const revalidate = 3600;

const APPLE_TEAM_ID = process.env.IOS_APPLE_TEAM_ID ?? 'TEAMID';
const BUNDLE_ID = 'app.stockwars.mobile';

export function GET() {
  const aasa = {
    applinks: {
      details: [
        {
          appIDs: [`${APPLE_TEAM_ID}.${BUNDLE_ID}`],
          // Components list — explicit per-route whitelist. Anything
          // not enumerated here falls back to Safari, which is the
          // right default for marketing / legal pages we'd rather
          // not deep-link.
          components: [
            { '/': '/s/*', comment: 'Stock detail pages' },
            { '/': '/u/*', comment: 'Public profiles' },
            { '/': '/clans/*', comment: 'Clan pages' },
            { '/': '/leaderboards', comment: 'Leaderboards landing' },
            { '/': '/leaderboards/*', comment: 'Leaderboard categories' },
            { '/': '/portfolio', comment: 'Portfolio (deep link from share)' },
            { '/': '/refer*', comment: 'Referral landing pages' },
          ],
        },
      ],
    },
    // Web credentials / activity continuation aren't used yet — only
    // applinks is populated. Adding the empty webcredentials block
    // here makes future shared-keychain rollout a copy-paste add.
  };
  return new NextResponse(JSON.stringify(aasa), {
    status: 200,
    headers: {
      'Content-Type': 'application/json',
      'Cache-Control': 'public, max-age=3600, s-maxage=3600',
    },
  });
}
