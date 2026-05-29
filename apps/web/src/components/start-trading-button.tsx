'use client';

import { OrbitLoaderMini } from '@/components/orbit-loader';
import { useLoadingOverlay } from '@/components/providers/loading-overlay-provider';
import { Button } from '@/components/ui/button';
import { api } from '@/lib/api';
import { DURATIONS, EASES } from '@/lib/motion';
import { useAuth, useSignIn } from '@clerk/nextjs';
import { motion } from 'framer-motion';
import { ArrowUpRight } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useState } from 'react';

const ONBOARDING_STORAGE_KEY = 'stockwars:onboarding:step';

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
  const overlay = useLoadingOverlay();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const ready = authLoaded && signInLoaded;

  async function handleClick() {
    if (!ready) return;
    setError(null);

    // If a Clerk session already exists (returning user, second tab, etc.),
    // skip the guest signup flow AND the onboarding tutorial — they've
    // already been through it once. Send them straight to the app.
    if (isSignedIn) {
      router.push('/markets');
      return;
    }

    if (!signIn || !setActive) return;
    setBusy(true);
    overlay.show();
    try {
      const referredByCode = readReferrerCookie();
      const { ticket } = await api.createGuest(referredByCode ? { referredByCode } : {});
      const attempt = await signIn.create({ strategy: 'ticket', ticket });
      if (attempt.status !== 'complete' || !attempt.createdSessionId) {
        throw new Error(`Unexpected sign-in status: ${attempt.status}`);
      }
      await setActive({ session: attempt.createdSessionId });
      // Activate the in-app guided tour. The OnboardingProvider in
      // AppShell reads this localStorage key on mount and shows the
      // sticky banner above the markets list. Setting it BEFORE the
      // navigation means the banner is up on the very first paint of
      // /markets — no flash of empty chrome.
      if (typeof window !== 'undefined') {
        window.localStorage.setItem(ONBOARDING_STORAGE_KEY, 'pick');
      }
      // Hard navigation instead of `router.push`. The soft client-side
      // push was racing against Clerk's session activation: the new
      // session id was committed locally but Next's RSC cache for the
      // (app) shell still held the unauthenticated payload, so the
      // markets page sat in its loading state until the user manually
      // refreshed. A full document navigation forces every component
      // tree to remount with the authenticated session attached.
      if (typeof window !== 'undefined') {
        window.location.assign('/markets');
        return;
      }
      router.push('/markets');
      // Leave the overlay up through the navigation — loading.tsx
      // takes over once Next's route segment Suspense fires.
    } catch (err) {
      console.error(err);
      setError('Could not start a guest session. Try again in a moment.');
      setBusy(false);
      overlay.hide();
    }
  }

  // While auth is still booting or the click is in flight, swap the
  // label for the mini orbit — the global overlay covers the
  // post-click navigation but the button-internal pending state still
  // needs feedback. Once ready and idle, the contextual CTA copy
  // shows.
  const isPending = !ready || busy;
  const idleLabel = isSignedIn ? 'Open your portfolio' : 'Start Trading — No Signup';

  return (
    <div className="flex flex-col gap-2">
      {/* Hover lift + tap depress give the primary CTA a tactile
          press affordance without overriding the underlying Button
          variant. Reduced-motion users see no transform (handled
          globally via <MotionConfig reducedMotion="user">). */}
      <motion.div
        whileHover={{ y: -2 }}
        whileTap={{ scale: 0.97 }}
        transition={{ duration: DURATIONS.fast, ease: EASES.standard }}
      >
        <Button
          size="lg"
          className="font-display text-base shadow-lg shadow-brand-lime/20"
          onClick={handleClick}
          disabled={isPending}
        >
          {isPending ? (
            <OrbitLoaderMini />
          ) : (
            <>
              {idleLabel}
              <ArrowUpRight className="ml-1 h-5 w-5" />
            </>
          )}
        </Button>
      </motion.div>
      {error ? <p className="text-xs text-brand-down">{error}</p> : null}
    </div>
  );
}
