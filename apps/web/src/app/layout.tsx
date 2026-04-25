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

export const metadata: Metadata = {
  title: 'Stock Wars — Trade stocks of anything',
  description: 'Create stocks of memes, friends, inside jokes. Trade them. Top the leaderboard.',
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
  return isRealClerkKey ? <ClerkProvider>{html}</ClerkProvider> : html;
}
