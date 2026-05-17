import * as WebBrowser from 'expo-web-browser';
import { Platform } from 'react-native';

/**
 * Open a Stripe Checkout URL inside the app via SFSafariViewController
 * (iOS) / Chrome Custom Tabs (Android) — never punting the user out
 * to the system browser. Both surfaces render as a sheet attached to
 * the app, so dismissing them returns the user right back to the
 * screen they were on.
 *
 * Why not `openAuthSessionAsync`? That uses ASWebAuthenticationSession,
 * which is designed for OAuth-style auth flows that redirect back to
 * a registered scheme. Our Stripe success URL points at the web app
 * (https://stockwars.app/...) — there's no mobile-scheme deep link
 * for the redirect to consume. `openBrowserAsync` with the page-sheet
 * presentation style hits the sweet spot: in-app feel, real cookies,
 * resolves on user dismissal.
 *
 * On Android the `controlsColor` / `toolbarColor` paint Chrome Custom
 * Tabs to match the Stock Wars chrome so the browser doesn't look
 * like a foreign surface dropped on top of the app.
 */
export async function openInAppCheckout(url: string): Promise<void> {
  await WebBrowser.openBrowserAsync(url, {
    // iOS page-sheet presentation keeps the chrome attached to the
    // app rather than the system-modal full-screen browser.
    presentationStyle:
      Platform.OS === 'ios'
        ? WebBrowser.WebBrowserPresentationStyle.PAGE_SHEET
        : WebBrowser.WebBrowserPresentationStyle.OVER_FULL_SCREEN,
    // Brand the Chrome Custom Tab chrome on Android.
    toolbarColor: '#0A0E1A',
    controlsColor: '#C4FF00',
    // Show the share + copy-URL in the in-app browser so the user
    // can hand the receipt link off without leaving the sheet.
    enableBarCollapsing: true,
    showInRecents: false,
  });
}
