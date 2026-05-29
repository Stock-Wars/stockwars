'use client';

import {
  IOS_APP_STORE_ID,
  type MobilePlatform,
  detectMobilePlatform,
  storeUrlFor,
} from '@/lib/app-store';
import { usePathname, useSearchParams } from 'next/navigation';
import { usePostHog } from 'posthog-js/react';
import {
  type ReactNode,
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react';
import { AppPromoModal, type AppPromoReason } from './AppPromoModal';
import { AppPromoStickyCta } from './AppPromoStickyCta';
import { AppPromoTopBanner } from './AppPromoTopBanner';

/**
 * "Get the app" push surfaces — single client provider mounted at
 * the root layout so every page (marketing + signed-in) participates
 * uniformly. Three surfaces total:
 *
 *   1. Slim top banner on mobile browsers (dismissible, sticky).
 *   2. Interstitial modal after key moments (first trade, first stock
 *      created, leaderboard appearance) — fired imperatively via
 *      `useAppPromo().triggerModal(reason)`.
 *   3. Sticky bottom CTA after 2+ screens of scroll on mobile.
 *
 * Desktop renders nothing — UA detection runs after mount, so SSR +
 * first paint match (no hydration flicker). All dismissals persist
 * to localStorage; modal triggers fire at most once per `reason`.
 *
 * Apple's iOS Smart App Banner (`<meta name="apple-itunes-app">`) is
 * declared statically in the root layout metadata; this provider
 * also keeps its `app-argument` updated to the current URL so the
 * native app opens to the same route the user was browsing.
 */

const TOP_BANNER_KEY = 'stockwars:promo:banner-dismissed';
const STICKY_CTA_KEY = 'stockwars:promo:cta-dismissed';
const MODAL_KEY_PREFIX = 'stockwars:promo:modal:';

type AppPromoContextValue = {
  triggerModal: (reason: AppPromoReason) => void;
};

const AppPromoContext = createContext<AppPromoContextValue | null>(null);

export function useAppPromo(): AppPromoContextValue {
  const ctx = useContext(AppPromoContext);
  // No-op fallback when the provider isn't mounted (e.g. unit tests).
  // The trigger surfaces are nice-to-have, not load-bearing, so a
  // missing provider shouldn't crash the page that called it.
  return ctx ?? { triggerModal: () => {} };
}

export function AppPromoProvider({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const posthog = usePostHog();

  const [platform, setPlatform] = useState<MobilePlatform>(null);
  const [bannerDismissed, setBannerDismissed] = useState(true);
  const [ctaDismissed, setCtaDismissed] = useState(true);
  const [modalReason, setModalReason] = useState<AppPromoReason | null>(null);

  // `?promo=1` query param forces the chrome on regardless of UA so
  // stakeholders / designers can preview the banner + sticky CTA on
  // desktop without DevTools emulation. Treats the device as iOS for
  // the store link (iOS link is also the right default for unknown
  // platforms — App Store is the bigger surface).
  const forcePromo = searchParams?.get('promo') === '1';
  const effectivePlatform: MobilePlatform = forcePromo ? 'ios' : platform;

  // After hydration, sniff UA + read dismiss state from localStorage.
  // Doing this in an effect (not during render) guarantees server +
  // initial client HTML match — the promo surfaces fade in on the
  // mobile second render rather than flashing on desktop.
  useEffect(() => {
    const detected = detectMobilePlatform();
    setPlatform(detected);
    if (typeof window === 'undefined') return;
    setBannerDismissed(window.localStorage.getItem(TOP_BANNER_KEY) === '1');
    setCtaDismissed(window.localStorage.getItem(STICKY_CTA_KEY) === '1');
    // eslint-disable-next-line no-console
    console.log('[app-promo]', {
      detectedPlatform: detected,
      ua: navigator.userAgent,
      bannerDismissed: window.localStorage.getItem(TOP_BANNER_KEY) === '1',
      ctaDismissed: window.localStorage.getItem(STICKY_CTA_KEY) === '1',
    });
  }, []);

  // Keep Apple's Smart App Banner pointing at the page the user is
  // currently on, so a tap that deep-links into the native app
  // resumes on the same screen. The meta tag itself is declared
  // statically in the root layout metadata; we just patch the
  // `app-argument` segment each navigation.
  // biome-ignore lint/correctness/useExhaustiveDependencies: pathname is the trigger; window.location.href is the value we read
  useEffect(() => {
    if (typeof document === 'undefined') return;
    const meta = document.querySelector<HTMLMetaElement>('meta[name="apple-itunes-app"]');
    if (!meta) return;
    meta.setAttribute(
      'content',
      `app-id=${IOS_APP_STORE_ID}, app-argument=${window.location.href}`,
    );
  }, [pathname]);

  const dismissBanner = useCallback(() => {
    setBannerDismissed(true);
    window.localStorage.setItem(TOP_BANNER_KEY, '1');
    posthog?.capture('app_promo_dismissed', { surface: 'top_banner' });
  }, [posthog]);

  const dismissCta = useCallback(() => {
    setCtaDismissed(true);
    window.localStorage.setItem(STICKY_CTA_KEY, '1');
    posthog?.capture('app_promo_dismissed', { surface: 'sticky_cta' });
  }, [posthog]);

  const triggerModal = useCallback(
    (reason: AppPromoReason) => {
      if (typeof window === 'undefined') return;
      const key = `${MODAL_KEY_PREFIX}${reason}`;
      if (window.localStorage.getItem(key) === '1') return;
      window.localStorage.setItem(key, '1');
      setModalReason(reason);
      posthog?.capture('app_promo_modal_shown', { reason });
    },
    [posthog],
  );

  const closeModal = useCallback(() => {
    setModalReason(null);
  }, []);

  const value = useMemo<AppPromoContextValue>(() => ({ triggerModal }), [triggerModal]);

  const showBanner = effectivePlatform !== null && !bannerDismissed;
  const showCta = effectivePlatform !== null && !ctaDismissed;

  return (
    <AppPromoContext.Provider value={value}>
      {showBanner ? (
        <AppPromoTopBanner
          storeUrl={storeUrlFor(effectivePlatform)}
          onDismiss={dismissBanner}
          forceVisible={forcePromo}
        />
      ) : null}
      {children}
      {showCta ? (
        <AppPromoStickyCta
          storeUrl={storeUrlFor(effectivePlatform)}
          onDismiss={dismissCta}
          forceVisible={forcePromo}
        />
      ) : null}
      {modalReason ? (
        <AppPromoModal
          reason={modalReason}
          storeUrl={storeUrlFor(effectivePlatform ?? 'ios')}
          onClose={closeModal}
        />
      ) : null}
    </AppPromoContext.Provider>
  );
}
