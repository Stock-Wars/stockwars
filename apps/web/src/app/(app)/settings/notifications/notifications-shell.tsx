'use client';

import { OrbitLoaderInline } from '@/components/orbit-loader';
import { Button } from '@/components/ui/button';
import { useAuthedApi } from '@/lib/use-authed-api';
import { useUser } from '@clerk/nextjs';
import Link from 'next/link';
import { useState } from 'react';

// Skip static prerender — this page calls useUser() and the build
// runs without Clerk env vars in waitlist-only deploys, which would
// throw "useUser can only be used within <ClerkProvider />".
export const dynamic = 'force-dynamic';

/**
 * Unsubscribe landing page linked from the daily digest email. CAN-SPAM
 * compliance wants this to be a single-action, no-login-required page.
 *
 * TODO(phase-3.3-followup): accept a signed JWT `?token=…` so the
 * unsubscribe action authenticates from the email link itself without
 * needing the user to be signed in. For now we require an active
 * session (matches the rest of /settings).
 */
export default function NotificationSettingsPage() {
  const api = useAuthedApi();
  const { user, isLoaded } = useUser();
  const [done, setDone] = useState(false);
  const [pending, setPending] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const muteAll = async () => {
    setPending(true);
    setErr(null);
    try {
      await api.setEmailDigestEnabled(false);
      setDone(true);
    } catch {
      setErr('Could not update. Try again.');
    } finally {
      setPending(false);
    }
  };

  if (!isLoaded) {
    return (
      <main className="container py-12">
        <OrbitLoaderInline />
      </main>
    );
  }
  if (!user) {
    return (
      <main className="container max-w-lg py-12">
        <h1 className="mb-3 font-display text-2xl text-brand-textPrimary">
          Sign in to manage notifications
        </h1>
        <p className="mb-6 font-body text-sm text-brand-textSecondary">
          We need to confirm it's you before changing your email preferences.
        </p>
        <Link href="/log-in">
          <Button className="font-display">Sign in</Button>
        </Link>
      </main>
    );
  }

  return (
    <main className="container max-w-lg py-12">
      <h1 className="mb-3 font-display text-2xl text-brand-textPrimary">Mute the daily digest</h1>
      {done ? (
        <>
          <p className="mb-6 font-body text-sm text-brand-textSecondary">
            Done. You won't receive any more daily digest emails. You can flip this back on any time
            from{' '}
            <Link href="/settings" className="text-brand-lime hover:underline">
              Settings
            </Link>
            .
          </p>
        </>
      ) : (
        <>
          <p className="mb-6 font-body text-sm text-brand-textSecondary">
            Tap below to stop the daily digest. The bell in the app keeps working — only the email
            goes silent.
          </p>
          <Button onClick={muteAll} disabled={pending} className="font-display">
            {pending ? 'Muting…' : 'Mute the digest'}
          </Button>
          {err ? <p className="mt-3 text-sm text-brand-down">{err}</p> : null}
        </>
      )}
    </main>
  );
}
