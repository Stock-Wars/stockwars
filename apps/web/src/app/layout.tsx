import { BanOverlay } from '@/components/BanOverlay';
import { AppPromoProvider } from '@/components/app-promo/AppPromoProvider';
import { LoadingOverlayProvider } from '@/components/providers/loading-overlay-provider';
import { MotionProvider } from '@/components/providers/motion-provider';
import { PostHogPageview } from '@/components/providers/posthog-pageview';
import { PHProvider } from '@/components/providers/posthog-provider';
import { WebVitalsReporter } from '@/components/providers/web-vitals-reporter';
import { IOS_APP_STORE_ID } from '@/lib/app-store';
import { stockWarsLocalization } from '@/lib/clerk-localization';
import { ClerkProvider } from '@clerk/nextjs';
import type { Metadata } from 'next';
import { Inter, JetBrains_Mono, Space_Grotesk } from 'next/font/google';
import { Suspense } from 'react';
import './globals.css';

// Mirror the gate used in middleware.ts: only mount ClerkProvider when a
// properly-formatted publishable key is present. Lets the scaffold run
// pre-Clerk-account; Phase 1 sets a real key and the provider activates.
const isRealClerkKey = /^pk_(test|live)_[A-Za-z0-9]+$/.test(
  process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY ?? '',
);

const display = Space_Grotesk({
  subsets: ['latin'],
  variable: '--font-display',
  display: 'swap',
  weight: ['400', '500', '700'],
});

const body = Inter({
  subsets: ['latin'],
  variable: '--font-body',
  display: 'swap',
});

const mono = JetBrains_Mono({
  subsets: ['latin'],
  variable: '--font-mono',
  display: 'swap',
});

// `metadataBase` makes every relative metadata URL (canonical,
// openGraph.url, openGraph.images, etc.) resolve against the right
// origin per environment — the same render produces localhost URLs
// in dev and stockwars.app URLs in prod. Without this, Next emits a
// dev-time warning and SSR-rendered link previews can ship the
// wrong host.
const APP_URL = process.env.NEXT_PUBLIC_APP_URL ?? 'http://localhost:3000';

const SHARE_DESCRIPTION =
  'A meme stock trading game where every stock is a meme, a friend, or an inside joke. Trade with virtual currency and see if your stock pumps or dies.';

export const metadata: Metadata = {
  metadataBase: new URL(APP_URL),
  title: {
    default: 'Stock Wars — Trade Memes, Friends, and Inside Jokes',
    template: '%s | Stock Wars',
  },
  description:
    'A meme stock trading game where every stock is a meme, a friend, or an inside joke. Trade with virtual currency, watch hype move prices, and see if your stock pumps or dies.',
  applicationName: 'Stock Wars',
  keywords: [
    'meme stock game',
    'stock market game',
    'social trading game',
    'fake stock market',
    'meme trading game',
  ],
  // Default OG card for any route that doesn't set its own — the
  // colocated `app/opengraph-image.tsx` (Stock Wars wordmark) auto-
  // wires into both `openGraph.images` and `twitter.images` via Next
  // 14 file convention. Don't set `images` here explicitly: doing so
  // OVERRIDES the auto-wire, dropping the dynamic card. Routes that
  // need a per-page OG (e.g. /s/[ticker]) drop their own
  // `opengraph-image.tsx` sibling, which overrides this default.
  openGraph: {
    type: 'website',
    siteName: 'Stock Wars',
    title: 'Stock Wars — Trade Memes, Friends, and Inside Jokes',
    description: SHARE_DESCRIPTION,
    url: 'https://stockwars.app',
  },
  twitter: {
    card: 'summary_large_image',
    title: 'Stock Wars — Trade Memes, Friends, and Inside Jokes',
    description: SHARE_DESCRIPTION,
  },
  alternates: { canonical: 'https://stockwars.app' },
  // iOS Smart App Banner — mobile Safari renders a native promo strip
  // at the top of the page pointing to the App Store listing (and
  // deep-links into the installed app if present). The
  // `app-argument` is updated client-side by `<AppPromoProvider />`
  // to carry the current URL, so the app opens to the same route.
  other: {
    'apple-itunes-app': `app-id=${IOS_APP_STORE_ID}`,
  },
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const html = (
    <html lang="en" className={`${display.variable} ${body.variable} ${mono.variable} dark`}>
      <body className="min-h-screen bg-background text-foreground">
        {/* Phase 6.5: PostHog provider wraps the tree so any client
            component can `usePostHog()`. Pageview tracker sits in a
            Suspense boundary because it reads `useSearchParams`. */}
        <PHProvider>
          <Suspense fallback={null}>
            <PostHogPageview />
          </Suspense>
          {/* Phase 1 perf investigation: log nav + CWV metrics. Inert by
              default — just console.log spans for diagnosis. */}
          <WebVitalsReporter />
          {/* Phase 6: full-screen lockout for banned users. Wraps every
              route — when banned, REPLACES children with the lockout
              screen so the underlying page (portfolio, /app, /stocks,
              etc.) doesn't even mount. No flash, no DevTools escape. */}
          <MotionProvider>
            <LoadingOverlayProvider>
              {/* Phase 2: "get the app" push surfaces — slim top
                  banner, sticky bottom CTA, and an interstitial
                  modal fired imperatively from key moments. Lives
                  at the root so marketing + signed-in routes share
                  the same chrome, and so dismissals persist across
                  navigations. */}
              <AppPromoProvider>
                <BanOverlay>{children}</BanOverlay>
              </AppPromoProvider>
            </LoadingOverlayProvider>
          </MotionProvider>
        </PHProvider>
      </body>
    </html>
  );
  // Phase 2.6.2 Fix 4: localization is a ClerkProvider-level config, not a
  // per-component prop — applied here so every hosted Clerk surface picks up
  // the "Log in" override on the SignUp footer.
  return isRealClerkKey ? (
    <ClerkProvider localization={stockWarsLocalization}>{html}</ClerkProvider>
  ) : (
    html
  );
}
