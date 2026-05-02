import { stockWarsLocalization } from '@/lib/clerk-localization';
import { ClerkProvider } from '@clerk/nextjs';
import type { Metadata } from 'next';
import { Inter, JetBrains_Mono, Space_Grotesk } from 'next/font/google';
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

export const metadata: Metadata = {
  metadataBase: new URL(APP_URL),
  title: {
    default: 'Stock Wars — Trade stocks of anything',
    template: '%s · Stock Wars',
  },
  description: 'Create stocks of memes, friends, inside jokes. Trade them. Top the leaderboard.',
  applicationName: 'Stock Wars',
  // Default OG card for any route that doesn't set its own — the
  // colocated `app/opengraph-image.tsx` (Stock Wars wordmark) auto-
  // wires here via Next 14 file convention. Routes that need a
  // dynamic per-page OG (e.g. /s/[ticker]) drop their own
  // `opengraph-image.tsx` sibling, which overrides this default.
  openGraph: {
    type: 'website',
    siteName: 'Stock Wars',
    title: 'Stock Wars — Trade stocks of anything',
    description: 'Create stocks of memes, friends, inside jokes. Trade them. Top the leaderboard.',
    url: '/',
  },
  twitter: {
    card: 'summary_large_image',
    title: 'Stock Wars — Trade stocks of anything',
    description: 'Create stocks of memes, friends, inside jokes. Trade them. Top the leaderboard.',
  },
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const html = (
    <html lang="en" className={`${display.variable} ${body.variable} ${mono.variable} dark`}>
      <body className="min-h-screen bg-background text-foreground">{children}</body>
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
