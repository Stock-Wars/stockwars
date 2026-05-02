'use client';

import { Button } from '@/components/ui/button';
import type { WaitlistSignupResponse } from '@stockwars/api-client';
import { ArrowRight } from 'lucide-react';
import { useState } from 'react';

// Hits the same-origin Next.js Route Handler instead of going
// through the cross-origin api-client. Same-origin keeps cookies
// simple, avoids preflight, and lets the waitlist deploy alone
// to Vercel without a separate API host.
async function postWaitlistSignup(body: {
  email: string;
  referredByCode?: string;
}): Promise<WaitlistSignupResponse> {
  const res = await fetch('/api/waitlist/signup', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`signup failed: ${res.status} ${text}`);
  }
  return (await res.json()) as WaitlistSignupResponse;
}

const REFERRAL_COOKIE = 'sw_waitlist_ref';

function readReferrerCookie(): string | undefined {
  if (typeof document === 'undefined') return undefined;
  const match = document.cookie.split('; ').find((r) => r.startsWith(`${REFERRAL_COOKIE}=`));
  return match?.slice(REFERRAL_COOKIE.length + 1);
}

function clearReferrerCookie(): void {
  if (typeof document === 'undefined') return;
  document.cookie = `${REFERRAL_COOKIE}=; Max-Age=0; Path=/; SameSite=Lax`;
}

type Props = {
  onSuccess: (result: WaitlistSignupResponse) => void;
};

/**
 * Pre-launch waitlist signup form. Submits to /api/waitlist/signup
 * with the email + the referrer cookie (set by /w/[code] when a
 * friend's link was clicked). On success, the parent transforms
 * the form area into the success card.
 */
export function WaitlistSignupForm({ onSuccess }: Props) {
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setError(null);

    const trimmed = email.trim().toLowerCase();
    if (!trimmed) {
      setError('Enter an email.');
      return;
    }
    // Cheap client-side gate so we don't burn a network roundtrip
    // on obvious typos. The server validates again with Zod.
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed)) {
      setError("That doesn't look like an email.");
      return;
    }

    setBusy(true);
    try {
      const referredByCode = readReferrerCookie();
      const body = referredByCode ? { email: trimmed, referredByCode } : { email: trimmed };
      const result = await postWaitlistSignup(body);
      // Cookie is single-use — once redeemed in a successful signup
      // it goes away. A user who later refers OTHERS will get their
      // own code embedded by the share buttons.
      clearReferrerCookie();
      onSuccess(result);
    } catch (err) {
      console.error(err);
      setError("Couldn't reach the waitlist. Try again in a moment.");
      setBusy(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="w-full">
      <div className="flex flex-col gap-3 sm:flex-row">
        <input
          type="email"
          name="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          required
          disabled={busy}
          autoComplete="email"
          inputMode="email"
          placeholder="your@email.com"
          aria-label="Email address"
          className="h-12 flex-1 rounded-md border border-border bg-brand-surface px-4 font-mono text-sm text-brand-textPrimary placeholder:text-brand-textSecondary focus:border-brand-lime focus:outline-none focus:ring-2 focus:ring-brand-lime/30 disabled:opacity-50 sm:text-base"
        />
        <Button
          type="submit"
          size="lg"
          disabled={busy}
          className="h-12 font-display text-base sm:h-12"
        >
          {busy ? 'Saving your spot…' : 'Get early access'}
          <ArrowRight className="ml-1 h-5 w-5" />
        </Button>
      </div>
      {error ? <p className="mt-3 font-mono text-xs text-brand-down">{error}</p> : null}
    </form>
  );
}
