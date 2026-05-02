import { GuestAwareClerkShell } from '@/components/guest-aware-clerk-shell';
import { Wordmark } from '@/components/wordmark';
import { clerkAppearance } from '@/lib/clerk-appearance';
import { SignIn } from '@clerk/nextjs';
import Link from 'next/link';

// Phase 2.6 reset: Clerk's hosted <SignIn /> handles email-or-username
// identifier detection, the password field, the forgot-password flow, and
// any reverification policy. We theme it via `clerkAppearance` and keep our
// own page hero. The `[[...rest]]` catch-all matches Clerk's internal
// sub-paths (verification factors, password reset, etc.).
export const dynamic = 'force-dynamic';

export default function LogInPage() {
  return (
    <main className="flex min-h-screen flex-col">
      <header className="border-b border-border">
        <div className="container flex h-16 items-center">
          <Link href="/" className="flex items-center" aria-label="Stock Wars home">
            <Wordmark variant="horizontal" height={40} />
          </Link>
        </div>
      </header>

      <section className="flex flex-1 flex-col items-center justify-center px-4 py-16">
        <div className="mb-8 w-full max-w-md text-center">
          <h1 className="font-display text-4xl font-bold text-brand-textPrimary">Welcome back</h1>
          <p className="mt-2 text-brand-textSecondary">Log in to resume your account.</p>
        </div>

        <GuestAwareClerkShell>
          <SignIn
            appearance={clerkAppearance}
            path="/log-in"
            routing="path"
            signUpUrl="/sign-up"
            fallbackRedirectUrl="/app"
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
      </section>
    </main>
  );
}
