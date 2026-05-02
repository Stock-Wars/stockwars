import { GuestAwareClerkShell } from '@/components/guest-aware-clerk-shell';
import { Wordmark } from '@/components/wordmark';
import { clerkAppearance } from '@/lib/clerk-appearance';
import { SignUp } from '@clerk/nextjs';
import Link from 'next/link';

// Single signup surface. Clerk's hosted `<SignUp />` handles every
// input, password validation, email verification, factor selection,
// etc. — we don't ship a custom form. For active guests, the shell
// stamps a signed cookie carrying their Postgres user id, signs them
// out so Clerk's form renders, and the auth middleware auto-merges
// their data onto the new account on first authenticated request.
export const dynamic = 'force-dynamic';

export default function SignUpPage() {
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
            fallbackRedirectUrl="/app"
          />
        </GuestAwareClerkShell>

        <p className="mt-6 text-center text-sm text-brand-textSecondary">
          Already have an account?{' '}
          <Link href="/log-in" className="text-brand-lime hover:underline">
            Log in
          </Link>
        </p>
      </section>
    </main>
  );
}
