'use client';

import { Button } from '@/components/ui/button';
import { api } from '@/lib/api';
import { useAuth, useSignIn } from '@clerk/nextjs';
import { ArrowUpRight } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useState } from 'react';

const REFERRAL_COOKIE = 'stockwars_referrer';

function readReferrerCookie(): string | undefined {
  if (typeof document === 'undefined') return undefined;
  const match = document.cookie.split('; ').find((r) => r.startsWith(`${REFERRAL_COOKIE}=`));
  return match?.slice(REFERRAL_COOKIE.length + 1);
}

export function StartTradingButton() {
  const { isLoaded: authLoaded, isSignedIn } = useAuth();
  const { signIn, setActive, isLoaded: signInLoaded } = useSignIn();
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const ready = authLoaded && signInLoaded;

  async function handleClick() {
    if (!ready) return;
    setError(null);

    // If a Clerk session already exists (returning user, second tab, etc.),
    // skip the guest signup flow entirely — just send them to the app.
    if (isSignedIn) {
      router.push('/app');
      return;
    }

    if (!signIn || !setActive) return;
    setBusy(true);
    try {
      const referredByCode = readReferrerCookie();
      const { ticket } = await api.createGuest(referredByCode ? { referredByCode } : {});
      const attempt = await signIn.create({ strategy: 'ticket', ticket });
      if (attempt.status !== 'complete' || !attempt.createdSessionId) {
        throw new Error(`Unexpected sign-in status: ${attempt.status}`);
      }
      await setActive({ session: attempt.createdSessionId });
      router.push('/app');
    } catch (err) {
      console.error(err);
      setError('Could not start a guest session. Try again in a moment.');
      setBusy(false);
    }
  }

  const label = !ready
    ? 'Loading…'
    : busy
      ? 'Spinning up your portfolio…'
      : isSignedIn
        ? 'Open your portfolio'
        : 'Start Trading — No Signup';

  return (
    <div className="flex flex-col gap-2">
      <Button
        size="lg"
        className="font-display text-base"
        onClick={handleClick}
        disabled={!ready || busy}
      >
        {label}
        <ArrowUpRight className="ml-1 h-5 w-5" />
      </Button>
      {error ? <p className="text-xs text-brand-down">{error}</p> : null}
    </div>
  );
}
