import { GuestAwareClerkShell } from '@/components/guest-aware-clerk-shell';
import { Button } from '@/components/ui/button';
import { Wordmark } from '@/components/wordmark';
import { clerkAppearance } from '@/lib/clerk-appearance';
import { SignUp } from '@clerk/nextjs';
import type { Metadata } from 'next';
import Link from 'next/link';

// Single signup surface. Clerk's hosted `<SignUp />` handles every
// input, password validation, email verification, factor selection.
// For active guests, the shell stamps a signed cookie carrying their
// Postgres user id, signs them out so Clerk's form renders, and the
// auth middleware auto-merges their data onto the new account on
// first authenticated request.
export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  robots: { index: false, follow: false },
};

export default function SignUpPage() {
  return (
    <main className="flex min-h-screen flex-col">
      <header className="border-b border-border">
        <div className="container flex h-16 items-center justify-between gap-4">
          <Link href="/" className="flex items-center" aria-label="Stock Wars home">
            <Wordmark variant="horizontal" height={40} />
          </Link>
          {/* See /log-in for the parity rationale. On this page the
              relevant CTA is Log in (the visitor already has an
              account if they're hitting this nav). */}
          <div className="flex items-center gap-3">
            <Link
              href="/"
              className="font-mono text-xs uppercase tracking-wider text-brand-textSecondary transition-colors hover:text-brand-lime"
            >
              Start trading
            </Link>
            <Link href="/log-in">
              <Button size="sm" variant="outline" className="rounded-full font-display">
                Log in
              </Button>
            </Link>
          </div>
        </div>
      </header>

      {/* See /log-in for the centering rationale. */}
      <section className="flex flex-1 items-center justify-center px-4 py-16">
        <div className="w-full max-w-md">
          <div className="mb-8 text-center">
            <h1 className="font-display text-4xl font-bold text-brand-textPrimary">
              Create your account
            </h1>
            <p className="mt-2 text-brand-textSecondary">
              Save your progress and play from any device.
            </p>
          </div>

          <GuestAwareClerkShell>
            <SignUp
              appearance={clerkAppearance}
              path="/sign-up"
              routing="path"
              signInUrl="/log-in"
              fallbackRedirectUrl="/markets"
            />
          </GuestAwareClerkShell>

          <p className="mt-6 text-center text-sm text-brand-textSecondary">
            Already have an account?{' '}
            <Link href="/log-in" className="text-brand-lime hover:underline">
              Log in
            </Link>
          </p>
        </div>
      </section>
    </main>
  );
}
