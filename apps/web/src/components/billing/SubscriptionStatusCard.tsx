'use client';

import { Button } from '@/components/ui/button';
import type { SubscriptionStatusResponse } from '@stockwars/api-client';
import { CheckCircle2 } from 'lucide-react';
import Link from 'next/link';
import { type FC, useState } from 'react';
import { CancelConfirmModal } from './CancelConfirmModal';
import { VipFeaturesModal } from './VipFeaturesModal';

/**
 * Phase 7: subscription state card.
 *
 * Three top-level visual states:
 *   - no subscription   → upsell with monthly + yearly buttons
 *   - active VIP        → renewal date + Cancel button
 *   - canceled, paid    → "Active until X" + Resume button (only valid
 *                         while we're inside the paid period)
 *
 * Other statuses (PAST_DUE / INCOMPLETE / UNPAID) collapse to a
 * neutral message with a Cancel option — most are transient and the
 * webhook will move us back into the right state.
 */

export type SubscriptionStatusCardProps = {
  subscription: SubscriptionStatusResponse | null;
  pending: 'monthly' | 'yearly' | 'cancel' | 'resume' | null;
  errorText: string | null;
  onUpgrade: (plan: 'monthly' | 'yearly') => void;
  onCancel: () => void;
  onResume: () => void;
  /**
   * When true, the active-VIP variants render a compact "you're VIP,
   * manage your subscription in Settings" pointer instead of the
   * cancel / resume buttons. Used on /settings/billing — that page
   * is now strictly the shop (currency packs + upsell pitch);
   * subscription lifecycle lives on /settings. Default false keeps
   * the full management UI for any caller that still wants it.
   */
  hideManagement?: boolean;
};

function formatPeriodEnd(iso: string): string {
  return new Date(iso).toLocaleDateString('en-US', {
    month: 'long',
    day: 'numeric',
    year: 'numeric',
  });
}

export const SubscriptionStatusCard: FC<SubscriptionStatusCardProps> = ({
  subscription,
  pending,
  errorText,
  onUpgrade,
  onCancel,
  onResume,
  hideManagement = false,
}) => {
  const [featuresOpen, setFeaturesOpen] = useState(false);
  const [cancelConfirmOpen, setCancelConfirmOpen] = useState(false);
  if (!subscription) {
    return (
      <>
        <section className="rounded-2xl border border-border bg-brand-surface p-6">
          {/* Stripped layout: brand wordmark on the left with a
              "verified" green check, primary CTA on the right. No
              feature list, no pricing — both live behind the button.
              The whole pitch is "this is a thing, click to learn more." */}
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="inline-flex items-center gap-2">
              <h2 className="font-display text-3xl font-bold text-brand-textPrimary">VIP</h2>
              <CheckCircle2
                className="text-brand-up"
                size={26}
                strokeWidth={2.25}
                aria-label="Verified perks"
              />
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <Button
                onClick={() => onUpgrade('monthly')}
                disabled={pending !== null}
                className="font-display"
              >
                {pending === 'monthly' ? 'Redirecting…' : 'Subscribe'}
              </Button>
              <Button
                variant="outline"
                onClick={() => setFeaturesOpen(true)}
                disabled={pending !== null}
                className="font-display"
              >
                See all features →
              </Button>
            </div>
          </div>
          {errorText ? <p className="mt-3 text-xs text-brand-down">{errorText}</p> : null}
        </section>
        <VipFeaturesModal
          open={featuresOpen}
          onClose={() => setFeaturesOpen(false)}
          onUpgrade={onUpgrade}
          pending={pending}
          errorText={errorText}
        />
      </>
    );
  }

  const planLabel = subscription.plan === 'VIP_YEARLY' ? 'VIP Yearly' : 'VIP Monthly';
  const periodEndPretty = formatPeriodEnd(subscription.currentPeriodEnd);

  if (subscription.status === 'ACTIVE' && subscription.cancelAtPeriodEnd) {
    return (
      <section className="rounded-2xl border border-border bg-brand-surface p-6">
        <h2 className="font-display text-xl text-brand-textPrimary">{planLabel} — canceling</h2>
        <p className="mt-2 font-body text-sm text-brand-textSecondary">
          Active until {periodEndPretty}. After that, your VIP perks turn off but your stocks keep
          their lime checkmark.
        </p>
        {hideManagement ? (
          <p className="mt-4 text-xs text-brand-textSecondary">
            <Link href="/settings" className="text-brand-lime hover:underline">
              Manage your subscription in Settings →
            </Link>
          </p>
        ) : (
          <div className="mt-5">
            <Button onClick={onResume} disabled={pending !== null} className="font-display">
              {pending === 'resume' ? 'Resuming…' : 'Resume subscription'}
            </Button>
          </div>
        )}
        {errorText ? <p className="mt-3 text-xs text-brand-down">{errorText}</p> : null}
      </section>
    );
  }

  if (subscription.status === 'ACTIVE') {
    return (
      <>
        <section className="rounded-2xl border border-brand-lime/40 bg-brand-surface p-6">
          <h2 className="font-display text-xl text-brand-lime">{planLabel}</h2>
          <p className="mt-2 font-body text-sm text-brand-textSecondary">
            Renews {periodEndPretty}.
          </p>
          <div className="mt-5 flex flex-wrap items-center gap-3">
            {hideManagement ? (
              <Link
                href="/settings"
                className="font-mono text-xs uppercase tracking-wider text-brand-lime underline-offset-4 hover:underline"
              >
                Manage subscription in Settings →
              </Link>
            ) : (
              <Button
                onClick={() => setCancelConfirmOpen(true)}
                disabled={pending !== null}
                variant="outline"
                className="font-display"
              >
                {pending === 'cancel' ? 'Canceling…' : 'Cancel subscription'}
              </Button>
            )}
            <button
              type="button"
              onClick={() => setFeaturesOpen(true)}
              className="font-mono text-xs uppercase tracking-wider text-brand-lime underline-offset-4 hover:underline"
            >
              See all features →
            </button>
          </div>
          {errorText ? <p className="mt-3 text-xs text-brand-down">{errorText}</p> : null}
        </section>
        <VipFeaturesModal open={featuresOpen} onClose={() => setFeaturesOpen(false)} />
        {hideManagement ? null : (
          <CancelConfirmModal
            open={cancelConfirmOpen}
            periodEndPretty={periodEndPretty}
            pending={pending === 'cancel'}
            onConfirm={() => {
              setCancelConfirmOpen(false);
              onCancel();
            }}
            onClose={() => setCancelConfirmOpen(false)}
          />
        )}
      </>
    );
  }

  if (subscription.status === 'PAST_DUE') {
    return (
      <section className="rounded-2xl border border-brand-down/40 bg-brand-surface p-6">
        <h2 className="font-display text-xl text-brand-down">{planLabel} — payment failed</h2>
        <p className="mt-2 font-body text-sm text-brand-textSecondary">
          Stripe is retrying. If we still can't charge after the dunning window, your VIP turns off
          — update your card to keep VIP active.
        </p>
        <div className="mt-5">
          <Button
            onClick={onCancel}
            disabled={pending !== null}
            variant="outline"
            className="font-display"
          >
            {pending === 'cancel' ? 'Canceling…' : 'Cancel'}
          </Button>
        </div>
        {errorText ? <p className="mt-3 text-xs text-brand-down">{errorText}</p> : null}
      </section>
    );
  }

  // CANCELED / INCOMPLETE / UNPAID / INCOMPLETE_EXPIRED — same
  // stripped treatment as the no-sub state.
  return (
    <>
      <section className="rounded-2xl border border-border bg-brand-surface p-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="inline-flex items-center gap-2">
            <h2 className="font-display text-3xl font-bold text-brand-textPrimary">VIP</h2>
            <CheckCircle2
              className="text-brand-up"
              size={26}
              strokeWidth={2.25}
              aria-label="Verified perks"
            />
            <span className="ml-2 font-mono text-[11px] uppercase tracking-wider text-brand-textSecondary">
              {subscription.status.toLowerCase().replace(/_/g, ' ')}
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <Button
              onClick={() => onUpgrade('monthly')}
              disabled={pending !== null}
              className="font-display"
            >
              {pending === 'monthly' ? 'Redirecting…' : 'Subscribe'}
            </Button>
            <Button
              variant="outline"
              onClick={() => setFeaturesOpen(true)}
              disabled={pending !== null}
              className="font-display"
            >
              See all features →
            </Button>
          </div>
        </div>
        {errorText ? <p className="mt-3 text-xs text-brand-down">{errorText}</p> : null}
      </section>
      <VipFeaturesModal
        open={featuresOpen}
        onClose={() => setFeaturesOpen(false)}
        onUpgrade={onUpgrade}
        pending={pending}
        errorText={errorText}
      />
    </>
  );
};
