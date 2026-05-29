'use client';

import { useLoadingOverlay } from '@/components/providers/loading-overlay-provider';
import { Button } from '@/components/ui/button';
import { Wordmark } from '@/components/wordmark';
import { type KnownAccount, forgetAccount, getKnownAccounts } from '@/lib/known-accounts';
import { useAuth, useClerk } from '@clerk/nextjs';
import { ArrowLeft, UserPlus, X } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';

/**
 * Quick-pick page for hopping between identities on this browser.
 *
 * Constraints (explicit product call):
 *   - We do NOT use Clerk's multi-session feature (Pro-tier only).
 *   - At most one session is active at a time — picking an account
 *     here signs the current user out and lands them on /log-in with
 *     the email pre-filled, so they still have to enter the password.
 *   - The list is browser-local (localStorage). A new device sees an
 *     empty list and just gets the "Add account" path.
 *
 * Renders inside the (marketing) group, so no auth gate and no app
 * shell. Visitors who aren't signed in can still see + pick a known
 * account — the "sign out current" step is a no-op for them.
 */
export function SwitchAccountShell() {
  const router = useRouter();
  const { signOut } = useClerk();
  const { isSignedIn } = useAuth();
  const overlay = useLoadingOverlay();

  const [accounts, setAccounts] = useState<KnownAccount[] | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setAccounts(getKnownAccounts());
  }, []);

  const goToLogin = async (email: string | null) => {
    if (busy) return;
    setBusy(true);
    overlay.show();
    try {
      if (isSignedIn) await signOut();
      const target = email ? `/log-in?email=${encodeURIComponent(email)}` : '/log-in';
      window.location.href = target;
    } catch (err) {
      console.error('[stockwars] switch-account navigate failed', err);
      overlay.hide();
      setBusy(false);
    }
  };

  const onForget = (userId: string) => {
    forgetAccount(userId);
    setAccounts(getKnownAccounts());
  };

  return (
    <main className="flex min-h-screen flex-col">
      <header className="border-b border-border">
        <div className="container flex h-16 items-center justify-between gap-4">
          <Link href="/" className="flex items-center" aria-label="Stock Wars home">
            <Wordmark variant="horizontal" height={40} />
          </Link>
          <Link
            href={isSignedIn ? '/markets' : '/'}
            className="inline-flex items-center gap-1 font-mono text-xs uppercase tracking-wider text-brand-textSecondary transition-colors hover:text-brand-lime"
          >
            <ArrowLeft size={14} />
            Back
          </Link>
        </div>
      </header>

      <section className="flex flex-1 items-center justify-center px-4 py-16">
        <div className="w-full max-w-md">
          <div className="mb-8 text-center">
            <h1 className="font-display text-4xl font-bold text-brand-textPrimary">
              Switch account
            </h1>
            <p className="mt-2 text-brand-textSecondary">
              Pick another account on this device, or add a new one.
            </p>
          </div>

          <div className="rounded-2xl border border-border bg-brand-surfaceElev p-2">
            {accounts === null ? (
              // Pre-hydration placeholder. Matches the list row height
              // so the layout doesn't jump when the real list mounts.
              <div className="h-16 animate-pulse rounded-xl bg-brand-surface" />
            ) : accounts.length === 0 ? (
              <p className="px-4 py-6 text-center font-body text-sm text-brand-textSecondary">
                No saved accounts on this device yet — sign in once and you'll see them here.
              </p>
            ) : (
              <ul className="space-y-1">
                {accounts.map((acc) => (
                  <li key={acc.userId} className="relative">
                    <button
                      type="button"
                      onClick={() => void goToLogin(acc.email)}
                      disabled={busy}
                      className="flex w-full items-center gap-3 rounded-xl px-3 py-3 text-left transition-colors hover:bg-brand-surface disabled:opacity-50"
                    >
                      {acc.profileImageUrl ? (
                        /* eslint-disable-next-line @next/next/no-img-element */
                        <img
                          src={acc.profileImageUrl}
                          alt=""
                          className="h-10 w-10 rounded-full border border-brand-lime/40 object-cover"
                        />
                      ) : (
                        <span className="flex h-10 w-10 items-center justify-center rounded-full border border-brand-lime/40 bg-brand-surface font-display text-base font-bold text-brand-lime">
                          {acc.username.charAt(0).toUpperCase()}
                        </span>
                      )}
                      <span className="flex min-w-0 flex-1 flex-col">
                        <span className="truncate font-display text-base text-brand-textPrimary">
                          {acc.username}
                        </span>
                        {acc.email ? (
                          <span className="truncate font-mono text-xs text-brand-textSecondary">
                            {acc.email}
                          </span>
                        ) : null}
                      </span>
                    </button>
                    {/* Per-row "forget" button — stops the list from
                        getting cluttered when someone signs in once
                        on a public computer. Pure local-state — does
                        NOT delete the Clerk user. */}
                    <button
                      type="button"
                      onClick={() => onForget(acc.userId)}
                      aria-label={`Forget ${acc.username}`}
                      className="absolute right-2 top-1/2 inline-flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-full text-brand-textSecondary opacity-0 transition-opacity hover:bg-brand-surface hover:text-brand-textPrimary focus-visible:opacity-100 group-hover:opacity-100"
                    >
                      <X size={14} />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="mt-4">
            <Button
              type="button"
              onClick={() => void goToLogin(null)}
              disabled={busy}
              className="w-full"
              size="lg"
            >
              <UserPlus size={16} />
              Add a new account
            </Button>
          </div>

          <p className="mt-6 text-center text-xs text-brand-textSecondary">
            Saved accounts live only in this browser. You'll still need to enter the password to
            sign in.
          </p>
        </div>
      </section>
    </main>
  );
}
