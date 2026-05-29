'use client';

import { CancelConfirmModal } from '@/components/billing/CancelConfirmModal';
import { useVipPrompt } from '@/components/billing/VipPromptProvider';
import { OrbitLoaderInline } from '@/components/orbit-loader';
import { useLoadingOverlay } from '@/components/providers/loading-overlay-provider';
import { Button } from '@/components/ui/button';
import { useAuthedApi } from '@/lib/use-authed-api';
import type {
  CurrencyPackTier,
  PurchaseRow,
  SubscriptionStatusResponse,
} from '@stockwars/api-client';
import { type FC, useCallback, useEffect, useState } from 'react';

/**
 * Billing section that lives inline on /settings. Two subsections:
 * VIP (current subscription state, with subscribe/cancel/resume CTAs)
 * and All purchases (paginated history of currency packs + VIP
 * checkout sessions). Currency packs themselves are bought in /shop;
 * this surface is for managing/reviewing what's already been spent.
 */
export const SettingsBillingSection: FC = () => {
  return (
    <section className="mb-8 overflow-hidden rounded-2xl border border-border bg-brand-surface">
      <header className="border-b border-border px-6 py-4">
        <h2 className="font-display text-lg text-brand-textPrimary">Billing</h2>
        <p className="font-body text-xs text-brand-textSecondary">
          VIP subscription and purchase history.
        </p>
      </header>
      <VipSubsection />
      <AllPurchasesSubsection />
    </section>
  );
};

function VipSubsection() {
  const api = useAuthedApi();
  const vipPrompt = useVipPrompt();
  const overlay = useLoadingOverlay();
  const [subscription, setSubscription] = useState<SubscriptionStatusResponse | null | undefined>(
    undefined,
  );
  const [pending, setPending] = useState<'cancel' | 'resume' | 'subscribe' | null>(null);
  const [errorText, setErrorText] = useState<string | null>(null);
  const [cancelConfirmOpen, setCancelConfirmOpen] = useState(false);

  const refresh = useCallback(async () => {
    try {
      const res = await api.getMySubscription();
      setSubscription(res.subscription);
    } catch {
      setSubscription(null);
    }
  }, [api]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const onCancel = useCallback(async () => {
    setPending('cancel');
    setErrorText(null);
    try {
      await api.cancelMySubscription();
      await refresh();
    } catch {
      setErrorText("Couldn't cancel. Try again in a sec.");
    } finally {
      setPending(null);
    }
  }, [api, refresh]);

  const onResume = useCallback(async () => {
    setPending('resume');
    setErrorText(null);
    try {
      await api.resumeMySubscription();
      await refresh();
    } catch {
      setErrorText("Couldn't resume. Try again in a sec.");
    } finally {
      setPending(null);
    }
  }, [api, refresh]);

  // Direct path to Stripe checkout — skips the features modal for
  // users who already know they want VIP. The "Check it out" button
  // (next to it) preserves the discovery path for users who want to
  // see the features list first.
  const onSubscribeDirect = useCallback(async () => {
    setPending('subscribe');
    setErrorText(null);
    overlay.show();
    try {
      const { url } = await api.startVipCheckout('monthly');
      window.location.href = url;
    } catch {
      setErrorText("Couldn't start checkout. Try again.");
      setPending(null);
      overlay.hide();
    }
  }, [api, overlay]);

  const inactive = (
    <SubBlock title="VIP">
      <p className="font-body text-sm text-brand-textSecondary">
        You don't have an active VIP subscription. Unlock clans, custom stock images, 1% trading
        fees, and more.
      </p>
      <div className="mt-4 flex flex-wrap items-center gap-3">
        <Button onClick={onSubscribeDirect} disabled={pending !== null} className="font-display">
          {pending === 'subscribe' ? 'Redirecting…' : 'Subscribe'}
        </Button>
        <Button
          variant="outline"
          onClick={() => vipPrompt.show({ reason: 'settings_billing_check_it_out' })}
          className="font-display"
        >
          Check it out
        </Button>
      </div>
      {errorText ? <p className="mt-3 text-xs text-brand-down">{errorText}</p> : null}
    </SubBlock>
  );

  if (subscription === undefined) {
    return (
      <SubBlock title="VIP">
        <OrbitLoaderInline />
      </SubBlock>
    );
  }
  if (subscription === null) return inactive;

  const periodEndPretty = formatPeriodEnd(subscription.currentPeriodEnd);
  const planLabel = subscription.plan === 'VIP_YEARLY' ? 'VIP Yearly' : 'VIP Monthly';

  if (subscription.status === 'ACTIVE' && subscription.cancelAtPeriodEnd) {
    return (
      <SubBlock title="VIP">
        <p className="font-body text-sm text-brand-textSecondary">
          {planLabel} — canceling. Active until {periodEndPretty}.
        </p>
        <div className="mt-4 flex flex-wrap items-center gap-3">
          <Button onClick={onResume} disabled={pending !== null} className="font-display">
            {pending === 'resume' ? 'Resuming…' : 'Resume subscription'}
          </Button>
        </div>
        {errorText ? <p className="mt-3 text-xs text-brand-down">{errorText}</p> : null}
      </SubBlock>
    );
  }

  if (subscription.status === 'ACTIVE') {
    return (
      <SubBlock title="VIP">
        <div className="font-display text-base text-brand-lime">{planLabel}</div>
        <p className="mt-1 font-body text-sm text-brand-textSecondary">Renews {periodEndPretty}.</p>
        <div className="mt-4 flex flex-wrap items-center gap-3">
          <Button
            onClick={() => setCancelConfirmOpen(true)}
            disabled={pending !== null}
            variant="outline"
            className="font-display"
          >
            {pending === 'cancel' ? 'Canceling…' : 'Cancel subscription'}
          </Button>
        </div>
        {errorText ? <p className="mt-3 text-xs text-brand-down">{errorText}</p> : null}
        <CancelConfirmModal
          open={cancelConfirmOpen}
          periodEndPretty={periodEndPretty}
          pending={pending === 'cancel'}
          onConfirm={() => {
            setCancelConfirmOpen(false);
            void onCancel();
          }}
          onClose={() => setCancelConfirmOpen(false)}
        />
      </SubBlock>
    );
  }

  // CANCELED / INCOMPLETE / PAST_DUE / etc — surface the same
  // subscribe path. Recovery (update card etc.) is handled by Stripe
  // at the next checkout.
  return inactive;
}

function AllPurchasesSubsection() {
  const api = useAuthedApi();
  const [rows, setRows] = useState<PurchaseRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const res = await api.getMyPurchases({ limit: 20 });
        if (!cancelled) setRows(res.items);
      } catch {
        if (!cancelled) setError("Couldn't load purchases.");
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [api]);

  return (
    <SubBlock title="Recent purchases" last>
      {rows === null && !error ? <OrbitLoaderInline /> : null}
      {error ? <p className="font-mono text-xs text-brand-down">{error}</p> : null}
      {rows && rows.length === 0 ? (
        <p className="font-body text-sm text-brand-textSecondary">No purchases yet.</p>
      ) : null}
      {rows && rows.length > 0 ? (
        <ul className="divide-y divide-border">
          {rows.map((row) => (
            <li key={row.id} className="py-3 first:pt-0 last:pb-0">
              <div className="flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="font-body text-sm text-brand-textPrimary">
                    {describePurchase(row)}
                  </div>
                  <div className="font-mono text-[11px] uppercase tracking-wider text-brand-textSecondary">
                    {formatPurchaseDate(row.createdAt)} · {row.status.toLowerCase()}
                    {row.refundedAmountCents
                      ? ` · refunded ${formatUSD(row.refundedAmountCents, row.currency)}`
                      : ''}
                  </div>
                </div>
                <div className="shrink-0 font-mono text-sm text-brand-textPrimary">
                  {formatUSD(row.amountCents, row.currency)}
                </div>
              </div>
            </li>
          ))}
        </ul>
      ) : null}
    </SubBlock>
  );
}

function SubBlock({
  title,
  children,
  last,
}: {
  title: string;
  children: React.ReactNode;
  last?: boolean;
}) {
  return (
    <div className={last ? 'px-6 py-5' : 'border-b border-border px-6 py-5'}>
      <h3 className="mb-3 font-body text-xs uppercase tracking-wider text-brand-textSecondary">
        {title}
      </h3>
      {children}
    </div>
  );
}

const PACK_LABELS: Record<CurrencyPackTier, string> = {
  PACK_099: '$0.99 currency pack',
  PACK_199: '$1.99 currency pack',
  PACK_499: '$4.99 currency pack',
  PACK_999: '$9.99 currency pack',
  PACK_1999: '$19.99 currency pack',
  PACK_4999: '$49.99 currency pack',
  PACK_9999: '$99.99 currency pack',
};

function describePurchase(row: PurchaseRow): string {
  if (row.packTier) return PACK_LABELS[row.packTier];
  // VIP subscriptions come back from the API as synthetic rows with
  // `cosmeticGranted: 'vip_monthly' | 'vip_yearly'`. Surface those as
  // clean "VIP Monthly" / "VIP Yearly" instead of the raw cosmetic
  // slug ("Cosmetic · vip_monthly" looks like a bug to the user).
  if (row.cosmeticGranted === 'vip_monthly') return 'VIP Monthly subscription';
  if (row.cosmeticGranted === 'vip_yearly') return 'VIP Yearly subscription';
  if (row.cosmeticGranted) return `Cosmetic · ${row.cosmeticGranted}`;
  return 'VIP subscription';
}

function formatPurchaseDate(iso: string): string {
  return new Date(iso).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

function formatUSD(amountCents: number, currency: string): string {
  const value = amountCents / 100;
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: currency || 'USD',
  }).format(value);
}

function formatPeriodEnd(iso: string): string {
  return new Date(iso).toLocaleDateString('en-US', {
    month: 'long',
    day: 'numeric',
    year: 'numeric',
  });
}
