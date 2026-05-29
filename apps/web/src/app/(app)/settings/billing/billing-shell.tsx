'use client';

import { DevVipPanel } from '@/components/billing/DevVipPanel';
import { PackComparison } from '@/components/billing/PackComparison';
import { PackTierCard } from '@/components/billing/PackTierCard';
import { PurchaseConfirmationModal } from '@/components/billing/PurchaseConfirmationModal';
import { SubscriptionStatusCard } from '@/components/billing/SubscriptionStatusCard';
import { TestModeBanner } from '@/components/billing/TestModeBanner';
import { OrbitLoaderInline } from '@/components/orbit-loader';
import { useLoadingOverlay } from '@/components/providers/loading-overlay-provider';
import { Button } from '@/components/ui/button';
import { useAuthedApi } from '@/lib/use-authed-api';
import { useUser } from '@clerk/nextjs';
import {
  ApiError,
  type CheckoutSessionResultResponse,
  type CurrencyPackTier,
  type SubscriptionStatusResponse,
} from '@stockwars/api-client';
import { CURRENCY_PACK_REWARDS, CURRENCY_PACK_TIERS } from '@stockwars/config';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';

/**
 * Phase 7 billing surface. Sections, top to bottom:
 *
 *   1. TEST MODE banner (sticky; auto-removes once live)
 *   2. Subscription status card (upsell or current state)
 *   3. Currency pack grid (7 cards)
 *   4. Spending cap meter
 *   5. Purchase history (paginated)
 *
 * Stripe Checkout is hosted — every "Buy" / "Upgrade" button hits the
 * API for a Checkout Session URL, then `window.location.href = url`.
 * Returns to `?success=true` or `?canceled=true` which we handle on
 * mount: success surfaces a toast + refetches sub/balance/history;
 * canceled silently strips the param.
 */
export function BillingShell() {
  const api = useAuthedApi();
  const overlay = useLoadingOverlay();
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const { user: clerkUser, isLoaded } = useUser();

  const [subscription, setSubscription] = useState<SubscriptionStatusResponse | null>(null);
  const [loadErr, setLoadErr] = useState<string | null>(null);

  const [subPending, setSubPending] = useState<'monthly' | 'yearly' | 'cancel' | 'resume' | null>(
    null,
  );
  const [subErr, setSubErr] = useState<string | null>(null);

  const [packPending, setPackPending] = useState<CurrencyPackTier | null>(null);
  const [packErr, setPackErr] = useState<string | null>(null);

  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  // Confirmation modal state. `pendingResult` reflects the current
  // session-poll status; `confirmedResult` is set once the poll lands
  // on a `pack` or `vip` kind, which also opens the modal.
  const [pendingResult, setPendingResult] = useState<'idle' | 'polling' | 'failed' | 'unknown'>(
    'idle',
  );
  const [confirmedResult, setConfirmedResult] = useState<Extract<
    CheckoutSessionResultResponse,
    { kind: 'pack' | 'vip' }
  > | null>(null);

  const refresh = useCallback(async () => {
    try {
      const subRes = await api.getMySubscription();
      setSubscription(subRes.subscription);
    } catch {
      setLoadErr("Couldn't load billing info. Try refreshing.");
    }
  }, [api]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  // Tracks the session id we're currently polling. Lives in its own
  // state (not derived from searchParams) so the polling effect below
  // doesn't cancel itself when we strip the URL params.
  const [pollSessionId, setPollSessionId] = useState<string | null>(null);

  // Read Stripe Checkout return params on mount, kick off the poll,
  // then strip the params. Splitting "react to URL" from "poll for
  // result" matters: `router.replace` causes `searchParams` to change,
  // which would re-fire this effect and cancel the in-flight poll if
  // both lived in one effect. The poll lives below, depending only on
  // `pollSessionId`.
  useEffect(() => {
    const success = searchParams.get('success');
    const canceled = searchParams.get('canceled');
    const sessionId = searchParams.get('session_id');
    if (!success && !canceled) return;

    // Strip the params so a refresh doesn't replay anything.
    const next = new URLSearchParams(searchParams.toString());
    next.delete('success');
    next.delete('canceled');
    next.delete('session_id');
    const qs = next.toString();
    router.replace(qs ? `${pathname}?${qs}` : pathname);

    if (success !== 'true') return;
    if (sessionId) {
      setPollSessionId(sessionId);
    } else {
      // Legacy URL without session_id — fall back to the simple banner.
      setSuccessMsg('Purchase confirmed — your cash and any cosmetics will arrive shortly.');
      void refresh();
    }
  }, [pathname, refresh, router, searchParams]);

  // Polling effect — only re-runs when pollSessionId changes. The
  // initial mount has it null (no-op); the URL effect above sets it
  // once when we land on `?success=true&session_id=cs_...`. We don't
  // null it on success — the modal owns its own dismissal lifecycle.
  //
  // Backoff schedule: 1s × 10 (snappy in the happy path), 2s × 15,
  // 3s × 10. Total budget ≈ 70 seconds, which covers Stripe webhook
  // delivery in dev (CLI forwarding) AND prod (occasional 30-60s
  // queue lag). The previous 15s ceiling was too aggressive — VIP
  // checkouts where the webhook landed at 16-30s would surface
  // "stripe is taking too long" even though the payment was fine.
  useEffect(() => {
    if (!pollSessionId) return;
    setPendingResult('polling');
    // The user just landed back from Stripe — surface the global
    // orbit overlay until we either confirm the purchase or hit a
    // terminal failure state. Without this the page renders the bare
    // shop while the webhook lands, which reads as "did anything
    // happen?".
    overlay.show();
    let cancelled = false;
    let overlayHidden = false;
    const releaseOverlay = () => {
      if (overlayHidden) return;
      overlayHidden = true;
      overlay.hide();
    };
    let attempts = 0;
    const MAX_ATTEMPTS = 35;
    const intervalForAttempt = (n: number): number => {
      if (n < 10) return 1000;
      if (n < 25) return 2000;
      return 3000;
    };
    const poll = async () => {
      while (!cancelled && attempts < MAX_ATTEMPTS) {
        attempts += 1;
        try {
          const res = await api.getCheckoutSessionResult(pollSessionId);
          if (cancelled) return;
          if (res.kind === 'pack' || res.kind === 'vip') {
            setConfirmedResult(res);
            setPendingResult('idle');
            releaseOverlay();
            void refresh();
            return;
          }
          if (res.kind === 'unknown') {
            setPendingResult('unknown');
            releaseOverlay();
            return;
          }
        } catch {
          // Transient error — keep retrying.
        }
        await new Promise((r) => setTimeout(r, intervalForAttempt(attempts)));
      }
      if (!cancelled) {
        setPendingResult('failed');
        releaseOverlay();
        void refresh();
      }
    };
    void poll();
    return () => {
      cancelled = true;
      releaseOverlay();
    };
  }, [api, pollSessionId, refresh, overlay]);

  const onUpgrade = async (plan: 'monthly' | 'yearly') => {
    setSubPending(plan);
    setSubErr(null);
    overlay.show();
    try {
      const { url } = await api.startVipCheckout(plan);
      window.location.href = url;
    } catch (err) {
      setSubErr(stripeErrorMessage(err) ?? "Couldn't start checkout. Try again.");
      setSubPending(null);
      overlay.hide();
    }
  };

  const onCancel = async () => {
    setSubPending('cancel');
    setSubErr(null);
    try {
      await api.cancelMySubscription();
      await refresh();
    } catch {
      setSubErr("Couldn't cancel. Try again in a sec.");
    } finally {
      setSubPending(null);
    }
  };

  const onResume = async () => {
    setSubPending('resume');
    setSubErr(null);
    try {
      await api.resumeMySubscription();
      await refresh();
    } catch {
      setSubErr("Couldn't resume. Try again in a sec.");
    } finally {
      setSubPending(null);
    }
  };

  const onBuyPack = async (tier: CurrencyPackTier) => {
    setPackPending(tier);
    setPackErr(null);
    overlay.show();
    try {
      const { url } = await api.startCurrencyPackCheckout(tier);
      window.location.href = url;
    } catch (err) {
      setPackErr(stripeErrorMessage(err) ?? "Couldn't start checkout. Try again.");
      setPackPending(null);
      overlay.hide();
    }
  };

  if (!isLoaded) {
    return (
      <main className="container py-12">
        <OrbitLoaderInline />
      </main>
    );
  }
  if (!clerkUser) {
    return (
      <main className="container max-w-lg py-12">
        <h1 className="mb-3 font-display text-2xl text-brand-textPrimary">Sign in</h1>
        <Link href="/log-in" className="text-brand-lime hover:underline">
          Sign in to manage your subscription.
        </Link>
      </main>
    );
  }

  return (
    <>
      <TestModeBanner />
      <main className="container max-w-3xl space-y-8 py-12">
        <div>
          <h1 className="font-display text-3xl text-brand-textPrimary">Shop</h1>
          <p className="mt-2 font-body text-sm text-brand-textSecondary">
            Subscribe to VIP and buy in-game cash. All payments go through Stripe — we never see
            your card. Manage an existing subscription from{' '}
            <Link href="/settings" className="text-brand-lime hover:underline">
              Settings
            </Link>
            .
          </p>
        </div>

        {successMsg ? (
          <div className="rounded-2xl border border-brand-lime/40 bg-brand-lime/5 p-4 text-sm text-brand-lime">
            {successMsg}
          </div>
        ) : null}

        {/* While polling, the global orbit overlay covers the page —
            no inline banner needed. The failed/unknown states below
            still render text because the overlay has already torn
            down and the user needs guidance. */}
        {pendingResult === 'failed' ? (
          <div className="rounded-2xl border border-brand-gold/40 bg-brand-gold/5 p-4 text-sm text-brand-gold">
            Your payment went through — Stripe is just slow to deliver the webhook this time.
            Refresh the page in a minute and your perks will be live. If they aren't, contact
            support@stockwars.app.
          </div>
        ) : null}
        {pendingResult === 'unknown' ? (
          <div className="rounded-2xl border border-brand-down/40 bg-brand-down/5 p-4 text-sm text-brand-down">
            We couldn't match this checkout session to your account. If you were charged, contact
            support@stockwars.app.
          </div>
        ) : null}

        {loadErr ? (
          <div className="rounded-2xl border border-brand-down/40 bg-brand-down/5 p-4 text-sm text-brand-down">
            {loadErr}{' '}
            <button type="button" onClick={refresh} className="underline">
              Retry
            </button>
          </div>
        ) : null}

        <DevVipPanel onChanged={refresh} />

        {/* VIP card is upsell-only on the shop page. Active VIPs see
            nothing here — their renewal date + cancel button live on
            /settings (one click away via the user menu). The hidden
            states reduce duplicate UI for subscribers; the cancel
            path itself is unchanged in click-count. */}
        {subscription?.status !== 'ACTIVE' ? (
          <SubscriptionStatusCard
            subscription={subscription}
            pending={subPending}
            errorText={subErr}
            onUpgrade={onUpgrade}
            onCancel={onCancel}
            onResume={onResume}
            hideManagement
          />
        ) : null}

        <section className="space-y-3">
          <div className="flex items-end justify-between gap-3">
            <h2 className="font-display text-xl text-brand-textPrimary">Currency packs</h2>
            <span className="font-mono text-[10px] uppercase tracking-wider text-brand-textSecondary">
              Stripe checkout · USD
            </span>
          </div>
          {/* Section-level Bronze banner. Every paid pack unlocks the
              Bronze prestige badge (paid path), so saying it once at
              the top reads as a guarantee instead of a repeated
              upsell on each card. */}
          <div className="flex items-start gap-3 rounded-2xl border border-brand-gold/30 bg-brand-gold/5 p-4">
            <span className="font-mono text-xs uppercase tracking-wider text-brand-gold">
              Every pack
            </span>
            <p className="text-sm text-brand-textPrimary">
              Unlocks the <span className="font-display font-semibold text-brand-gold">Bronze</span>{' '}
              prestige badge — your first paid pack sets it forever, even if you never buy again.
            </p>
          </div>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {CURRENCY_PACK_TIERS.map((tier) => (
              <PackTierCard
                key={tier}
                tier={tier}
                highlighted={Boolean(CURRENCY_PACK_REWARDS[tier].highlight)}
                pending={packPending === tier}
                disabledReason={null}
                onBuy={onBuyPack}
              />
            ))}
          </div>
          {packErr ? <p className="text-sm text-brand-down">{packErr}</p> : null}
          <PackComparison className="mt-4" />
        </section>
      </main>
      {confirmedResult ? (
        <PurchaseConfirmationModal
          result={confirmedResult}
          onDismiss={() => setConfirmedResult(null)}
        />
      ) : null}
    </>
  );
}

/**
 * Map known API errors to user-friendly text. Falls back to null so
 * the caller's default message is used.
 */
function stripeErrorMessage(err: unknown): string | null {
  if (!(err instanceof ApiError)) return null;
  const body = err.body as {
    error?: string;
    envVar?: string;
  } | null;
  if (body?.error === 'STRIPE_PRICE_NOT_CONFIGURED') {
    return "This tier isn't set up yet — try a different one.";
  }
  if (body?.error === 'STRIPE_NOT_CONFIGURED') {
    return 'Payments are temporarily unavailable.';
  }
  if (body?.error === 'ALREADY_SUBSCRIBED') {
    return "You're already subscribed.";
  }
  return null;
}
