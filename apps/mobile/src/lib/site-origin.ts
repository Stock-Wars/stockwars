import Constants from 'expo-constants';
import { apiBaseUrl } from './env';

/**
 * Best-effort site origin for shareable links. Production builds
 * point at https://stockwars.app — the link Stripe redirects to,
 * the OG card host, and the /r/<code> short-link path all live
 * there. Dev/preview environments can override via
 * EXPO_PUBLIC_SITE_URL on the Expo config; otherwise we derive
 * from `apiBaseUrl` by swapping the `api.` subdomain and falling
 * back to localhost if neither produces a public origin.
 *
 * Why not just hardcode? Web's `siteOrigin()` uses the same env
 * cascade so OG fetches resolve the same canonical host whether
 * triggered from web or mobile.
 */
export function siteOrigin(): string {
  const fromExtra = (Constants.expoConfig?.extra as Record<string, unknown> | undefined)
    ?.EXPO_PUBLIC_SITE_URL;
  if (typeof fromExtra === 'string' && fromExtra) return fromExtra.replace(/\/$/, '');
  const fromEnv = process.env.EXPO_PUBLIC_SITE_URL;
  if (fromEnv) return fromEnv.replace(/\/$/, '');
  // Try deriving from api.* host first; if the API URL doesn't look
  // like a stockwars host we fall back to the production origin so
  // share links from a dev build still resolve OG cards.
  try {
    const url = new URL(apiBaseUrl);
    if (url.hostname.includes('stockwars')) {
      return `${url.protocol}//${url.hostname.replace(/^api\./, '')}`.replace(/\/$/, '');
    }
  } catch {
    // Bad URL → ignore, use the default.
  }
  return 'https://stockwars.app';
}
