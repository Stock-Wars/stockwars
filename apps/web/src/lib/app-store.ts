/**
 * Canonical pointers to the Stock Wars native apps + helpers used by
 * the "download the app" promo surfaces (top banner, sticky bottom
 * CTA, interstitial modal, iOS Smart App Banner meta tag).
 *
 * The iOS app isn't on the App Store yet, so the App Store ID +
 * URLs below are intentional placeholders. When the real listings
 * exist, replace these constants with the production values (or
 * switch them to env-driven lookups). The promo chrome currently
 * always renders so the design can be QA'd before launch — once
 * the app ships, no consumers need to change.
 */

/** Apple App Store numeric app id. Placeholder until App Store Connect provisioning. */
export const IOS_APP_STORE_ID = '0000000000';

/** Apple App Store listing URL (used by the iOS path of "Get the app" CTAs). */
export const IOS_APP_STORE_URL = `https://apps.apple.com/app/stock-wars/id${IOS_APP_STORE_ID}`;

/** Google Play listing URL (used by the Android path of "Get the app" CTAs). */
export const ANDROID_PLAY_STORE_URL =
  'https://play.google.com/store/apps/details?id=app.stockwars.mobile';

export type MobilePlatform = 'ios' | 'android' | null;

/**
 * Best-effort UA sniff to pick the right store link. Runs only
 * client-side — calling this during SSR returns `null` so the promo
 * surfaces stay hidden until hydration confirms a real phone browser.
 *
 * MSStream check excludes IE on Windows Phone, which spoofs iPad in
 * its UA — extremely rare at this point but cheap to keep correct.
 */
export function detectMobilePlatform(): MobilePlatform {
  if (typeof navigator === 'undefined') return null;
  const ua = navigator.userAgent;
  const isWindowsPhoneIE = 'MSStream' in window;
  if (/iPad|iPhone|iPod/.test(ua) && !isWindowsPhoneIE) return 'ios';
  if (/Android/i.test(ua)) return 'android';
  return null;
}

/** Resolve the right store URL for the detected platform. iOS link is the safe default. */
export function storeUrlFor(platform: MobilePlatform): string {
  if (platform === 'android') return ANDROID_PLAY_STORE_URL;
  return IOS_APP_STORE_URL;
}
