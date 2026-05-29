import { GuestAwareClerkShell } from '@/components/guest-aware-clerk-shell';
import { Button } from '@/components/ui/button';
import { Wordmark } from '@/components/wordmark';
import { clerkAppearance } from '@/lib/clerk-appearance';
import { SignIn } from '@clerk/nextjs';
import type { Metadata } from 'next';
import Link from 'next/link';

// Clerk's hosted <SignIn /> handles email-or-username identifier
// detection, password, forgot-password, and step-up verification.
// We theme it via `clerkAppearance` and keep our own page chrome.
// The `[[...rest]]` catch-all matches Clerk's internal sub-paths
// (verification factors, password reset, etc.).
export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  robots: { index: false, follow: false },
};

export default function LogInPage({
  searchParams,
}: {
  searchParams?: { email?: string };
}) {
  // `?email=…` is set by /switch-account when the user picks a saved
  // account. Pre-filling the identifier field skips the typing step
  // (they still have to enter the password — that's the explicit
  // single-session constraint).
  const prefillEmail = searchParams?.email?.trim() ?? '';
  return (
    <main className="flex min-h-screen flex-col">
      <header className="border-b border-border">
        <div className="container flex h-16 items-center justify-between gap-4">
          <Link href="/" className="flex items-center" aria-label="Stock Wars home">
            <Wordmark variant="horizontal" height={40} />
          </Link>
          {/* Marketing header parity: the landing page surfaces Log in
              + Sign up. The auth pages dropped them, which made the
              header read as empty. Sign up is the relevant CTA from
              this page; the "start trading" link covers the guest
              path for visitors who don't want to make an account. */}
          <div className="flex items-center gap-3">
            <Link
              href="/"
              className="font-mono text-xs uppercase tracking-wider text-brand-textSecondary transition-colors hover:text-brand-lime"
            >
              Start trading
            </Link>
            <Link href="/sign-up">
              <Button size="sm" className="rounded-full font-display">
                Sign up
              </Button>
            </Link>
          </div>
        </div>
      </header>

      {/* Bulletproof centering: flex with both axes centered, single
          inner column at max-w-md. Avoids `grid place-items-center` —
          which interacts oddly with Clerk's `w-full` rootBox — and
          the prior `mx-auto` pattern, which left a visible left-of-
          center drift in Chrome reported by users. */}
      <section className="flex flex-1 items-center justify-center px-4 py-16">
        <div className="w-full max-w-md">
          <div className="mb-8 text-center">
            <h1 className="font-display text-4xl font-bold text-brand-textPrimary">Welcome back</h1>
            <p className="mt-2 text-brand-textSecondary">Log in to resume your account.</p>
          </div>

          <GuestAwareClerkShell>
            <SignIn
              appearance={clerkAppearance}
              path="/log-in"
              routing="path"
              signUpUrl="/sign-up"
              fallbackRedirectUrl="/markets"
              initialValues={prefillEmail ? { emailAddress: prefillEmail } : undefined}
            />
          </GuestAwareClerkShell>

          <p className="mt-6 text-center text-sm text-brand-textSecondary">
            Don&apos;t have an account?{' '}
            <Link href="/sign-up" className="text-brand-lime hover:underline">
              Sign up
            </Link>
          </p>
          <p className="mt-2 text-center text-xs text-brand-textSecondary">
            or{' '}
            <Link href="/" className="hover:underline">
              start trading without signing up
            </Link>
          </p>
        </div>
      </section>
    </main>
  );
}
