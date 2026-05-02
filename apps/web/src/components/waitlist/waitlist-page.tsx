'use client';

import { type Candle, CandleChart } from '@/components/waitlist/charts';
import { ProductProofSection } from '@/components/waitlist/product-proof-section';
import { WaitlistSignupForm } from '@/components/waitlist/signup-form';
import { WaitlistSuccessCard } from '@/components/waitlist/success-card';
import { Wordmark } from '@/components/wordmark';
import { useUser } from '@clerk/nextjs';
import type { WaitlistSignupResponse, WaitlistStatusResponse } from '@stockwars/api-client';
import { TrendingUp } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';

// Same-origin status fetch. See signup-form.tsx for why we don't
// reuse the api-client here.
async function fetchWaitlistStatus(code: string): Promise<WaitlistStatusResponse> {
  const res = await fetch(`/api/waitlist/status?code=${encodeURIComponent(code)}`);
  if (!res.ok) throw new Error(`status ${res.status}`);
  return (await res.json()) as WaitlistStatusResponse;
}

const STATUS_COOKIE = 'sw_waitlist_self';

function readSelfCookie(): string | undefined {
  if (typeof document === 'undefined') return undefined;
  const match = document.cookie.split('; ').find((r) => r.startsWith(`${STATUS_COOKIE}=`));
  return match?.slice(STATUS_COOKIE.length + 1);
}

function writeSelfCookie(code: string): void {
  if (typeof document === 'undefined') return;
  // 30 days. SameSite=Lax matches the referrer cookie set in /w/[code].
  document.cookie = `${STATUS_COOKIE}=${code}; Max-Age=2592000; Path=/; SameSite=Lax`;
}

function track(event: string, props: Record<string, unknown> = {}): void {
  if (typeof window === 'undefined') return;
  console.info('[analytics]', event, props);
}

// Hand-authored OHLC candles for the hero. Bullish trend ending
// at $42.80 to match the price label. Same vibe as the proof-section
// line chart, but rendered as real candlesticks because the hero is
// the page's centerpiece and the candles read as "this is a real
// product, not a marketing site."
const HERO_CANDLES: Candle[] = [
  { o: 19, h: 21, l: 18, c: 20 },
  { o: 20, h: 22, l: 19, c: 21 },
  { o: 21, h: 22, l: 19, c: 19 },
  { o: 19, h: 24, l: 19, c: 24 },
  { o: 24, h: 25, l: 22, c: 23 },
  { o: 23, h: 27, l: 22, c: 27 },
  { o: 27, h: 29, l: 26, c: 28 },
  { o: 28, h: 30, l: 27, c: 27 },
  { o: 27, h: 32, l: 27, c: 32 },
  { o: 32, h: 33, l: 30, c: 31 },
  { o: 31, h: 35, l: 31, c: 35 },
  { o: 35, h: 36, l: 33, c: 33 },
  { o: 33, h: 38, l: 32, c: 38 },
  { o: 38, h: 39, l: 35, c: 36 },
  { o: 36, h: 41, l: 36, c: 41 },
  { o: 41, h: 42, l: 39, c: 40 },
  { o: 40, h: 43, l: 39, c: 42 },
  { o: 42, h: 44, l: 41, c: 43 },
];

/**
 * Pre-launch waitlist surface. Above the fold: hero + email form
 * (or the success card once the user has signed up). Below the
 * fold: three product-proof sections + the legal trust line.
 *
 * On mount, checks for a self-cookie set by a prior signup —
 * /api/waitlist/status revives the success state so a refresh
 * doesn't drop the user back to the form. Claimed users get
 * bounced to /app since the in-app product is what they're
 * actually here for.
 *
 * Layout flips on success: the 2-column hero (form + chart)
 * collapses to a single centered column showing only the success
 * card. The marketing copy and chart are aimed at converting an
 * unconverted visitor; once they're in, that real estate becomes
 * noise around the position number.
 */
export function WaitlistPage() {
  const router = useRouter();
  const { user, isLoaded } = useUser();
  const [result, setResult] = useState<WaitlistStatusResponse | null>(null);
  const [restoring, setRestoring] = useState(true);

  // Bounce claimed (real-email) Clerk users to the in-app shell.
  // Guests stay on the waitlist — the spec is explicit that
  // anyone hitting / mid-launch sees the waitlist, not the game.
  useEffect(() => {
    if (!isLoaded) return;
    const primaryEmail = user?.primaryEmailAddress?.emailAddress ?? null;
    const isClaimedUser =
      Boolean(user) && primaryEmail !== null && !primaryEmail.startsWith('guest_');
    if (isClaimedUser) router.replace('/app');
  }, [isLoaded, user, router]);

  useEffect(() => {
    track('waitlist_page_viewed');
    const code = readSelfCookie();
    if (!code) {
      setRestoring(false);
      return;
    }
    let cancelled = false;
    fetchWaitlistStatus(code)
      .then((status) => {
        if (cancelled) return;
        setResult(status);
      })
      .catch(() => {
        // Code unknown / expired. Clear the stale cookie so we
        // don't ping the API on every page load.
        if (typeof document !== 'undefined') {
          document.cookie = `${STATUS_COOKIE}=; Max-Age=0; Path=/; SameSite=Lax`;
        }
      })
      .finally(() => {
        if (!cancelled) setRestoring(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  function handleSignup(signup: WaitlistSignupResponse) {
    writeSelfCookie(signup.referralCode);
    setResult({
      position: signup.position,
      joinPosition: signup.joinPosition,
      referralCode: signup.referralCode,
      referralUrl: signup.referralUrl,
      referralCount: signup.referralCount,
      totalSignups: signup.totalSignups,
    });
    track('waitlist_email_submitted', { alreadyOnWaitlist: signup.alreadyOnWaitlist });
  }

  return (
    <main className="flex min-h-screen flex-col bg-brand-midnight">
      <header className="border-b border-border">
        <div className="container flex h-16 items-center justify-center">
          <Wordmark variant="horizontal" height={32} />
        </div>
      </header>

      <section className="flex-1">
        <div className="container py-12 sm:py-16 md:py-24">
          {result ? (
            // Post-signup: just the success card, centered. Drops
            // the marketing copy + chart since they were aimed at
            // converting visitors who haven't converted yet.
            <div className="mx-auto max-w-xl">
              <WaitlistSuccessCard result={result} />
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-12 md:grid-cols-2 md:gap-16 md:items-center">
              <div>
                <p className="mb-4 inline-flex items-center gap-2 rounded-full border border-border bg-brand-surface px-3 py-1 font-mono text-xs uppercase tracking-wider text-brand-textSecondary">
                  <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-brand-lime" />
                  Launching soon
                </p>
                <h1 className="font-display text-4xl font-bold leading-tight tracking-tight md:text-6xl lg:text-7xl">
                  Trade stocks of <span className="text-brand-lime">literally anything</span>.
                </h1>
                <p className="mt-6 max-w-xl font-body text-lg text-brand-textSecondary md:text-xl">
                  Pump $LACROIX, dump $MONDAYS, find out who your friends really are. Get on the
                  list.
                </p>

                <div className="mt-8">
                  {restoring ? (
                    <div className="h-12 w-full animate-pulse rounded-md border border-border bg-brand-surface" />
                  ) : (
                    <WaitlistSignupForm onSuccess={handleSignup} />
                  )}
                </div>
              </div>

              <HeroVisual />
            </div>
          )}
        </div>
      </section>

      <section className="border-t border-border bg-brand-surface/40">
        <div className="container py-16 sm:py-20 md:py-24">
          <div className="grid grid-cols-1 gap-12 md:grid-cols-3 md:gap-10">
            <ProductProofSection
              visual="stock"
              caption="Create a stock of anything. Watch it pump or die."
            />
            <ProductProofSection
              visual="comments"
              caption="Everyone you know is trading. The comments hit different when you're up 240%."
            />
            <ProductProofSection
              visual="traders"
              caption="Climb the leaderboard. Or get rekt. Either way, everyone's watching."
            />
          </div>
        </div>
      </section>

      <footer className="border-t border-border">
        <div className="container flex h-16 items-center justify-center text-center">
          <p className="font-mono text-xs text-brand-textSecondary">
            Virtual currency only. No real money, no gambling. 13+.
          </p>
        </div>
      </footer>
    </main>
  );
}

/**
 * Hero visual — header (ticker + price + change %) and a real
 * candlestick chart filling the remainder. Bigger than the
 * proof-section card and the page's primary "see what this is"
 * surface, which is why it gets the candles (not the line chart).
 */
function HeroVisual() {
  return (
    <div className="relative flex aspect-[5/3] flex-col overflow-hidden rounded-2xl border border-border bg-brand-surface p-6">
      <div className="flex items-start justify-between">
        <div>
          <p className="font-display text-xs uppercase tracking-wider text-brand-textSecondary">
            $LACROIX
          </p>
          <p className="mt-1 font-mono text-2xl font-bold text-brand-textPrimary md:text-3xl">
            $42.80
          </p>
        </div>
        <div className="inline-flex items-center gap-1 rounded-full bg-brand-up/10 px-3 py-1 font-mono text-xs text-brand-up">
          <TrendingUp className="h-3.5 w-3.5" />
          +124%
        </div>
      </div>
      <CandleChart candles={HERO_CANDLES} className="mt-4 h-full w-full flex-1" />
    </div>
  );
}
