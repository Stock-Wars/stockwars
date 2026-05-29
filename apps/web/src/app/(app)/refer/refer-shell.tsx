'use client';

import { OrbitLoaderInline } from '@/components/orbit-loader';
import { ShareButton } from '@/components/sharing/ShareButton';
import { usePageTitle } from '@/components/shell/PageHeaderContext';
import { Button } from '@/components/ui/button';
import { siteOrigin } from '@/lib/site-origin';
import { useAuthedApi } from '@/lib/use-authed-api';
import { useAuth } from '@clerk/nextjs';
import {
  ApiError,
  type MeResponse,
  type ReferralsResponse,
  formatDollars,
} from '@stockwars/api-client';
import { CheckCircle2, Clock, Copy } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';

type LoadState =
  | { kind: 'loading' }
  | {
      kind: 'ready';
      me: MeResponse['user'];
      referrals: ReferralsResponse;
    }
  | { kind: 'error'; message: string };

export function ReferShell() {
  usePageTitle('Refer friends');
  const { isLoaded, isSignedIn } = useAuth();
  const router = useRouter();
  const api = useAuthedApi();
  const [state, setState] = useState<LoadState>({ kind: 'loading' });
  const [copied, setCopied] = useState(false);

  const reload = useCallback(async () => {
    try {
      const [meRes, referrals] = await Promise.all([api.me(), api.myReferrals()]);
      setState({ kind: 'ready', me: meRes.user, referrals });
    } catch (err) {
      const msg =
        err instanceof ApiError && err.status === 401
          ? 'Sign in to manage your referrals.'
          : 'Could not load referrals.';
      setState({ kind: 'error', message: msg });
    }
  }, [api]);

  useEffect(() => {
    if (!isLoaded) return;
    if (!isSignedIn) {
      router.replace('/');
      return;
    }
    void reload();
  }, [isLoaded, isSignedIn, reload, router]);

  if (state.kind === 'loading') {
    return (
      <main className="container py-12">
        <OrbitLoaderInline />
      </main>
    );
  }
  if (state.kind === 'error') {
    return <p className="container py-12 text-brand-down">{state.message}</p>;
  }

  const { me, referrals } = state;
  const referralUrl = `${siteOrigin()}/r/${me.referralCode}`;

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(referralUrl);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    } catch {
      // Ignore — desktop browsers may deny clipboard access on
      // non-secure contexts. The Share button below still works.
    }
  }

  return (
    <main className="container py-12">
      <div className="mb-8">
        <h1 className="font-display text-4xl font-bold text-brand-textPrimary">
          Get +$5,000 per friend
        </h1>
        <p className="mt-2 max-w-xl text-sm text-brand-textSecondary">
          You and your friend both get +$5,000 when they make their first trade. No cap on how many
          friends you can pull in.
        </p>
      </div>

      <div className="grid gap-6 md:grid-cols-3">
        <div className="md:col-span-2 rounded-2xl border border-border bg-brand-surface p-6">
          <div className="mb-2 font-mono text-xs uppercase tracking-wider text-brand-textSecondary">
            Your link
          </div>
          <div className="mb-4 break-all rounded-xl border border-border bg-brand-surfaceElev p-4 font-mono text-sm text-brand-textPrimary">
            {referralUrl}
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <Button onClick={copyLink} variant="outline">
              <Copy className="mr-1 h-4 w-4" />
              {copied ? 'Copied' : 'Copy link'}
            </Button>
            <ShareButton
              size="md"
              anchor="left"
              message={{
                context: 'profile',
                data: {
                  username: me.username,
                  netWorthCents: BigInt(me.cashBalance),
                  url: referralUrl,
                  // The refer page is always the owner's view; the
                  // referral URL drops the recipient into a signed-out
                  // sign-up flow but the share text is still first-
                  // person ("my stock wars profile") because the
                  // sender IS the profile owner.
                  isSelf: true,
                },
              }}
            />
          </div>
        </div>

        <div className="rounded-2xl border border-border bg-brand-surface p-6">
          <div className="mb-2 font-mono text-xs uppercase tracking-wider text-brand-textSecondary">
            Earned so far
          </div>
          <div className="mb-4 font-display text-4xl font-bold text-brand-lime">
            {formatDollars(referrals.totalEarnedCents)}
          </div>
          <div className="grid grid-cols-2 gap-2">
            <Stat label="Paid" value={referrals.paidCount} accent="lime" />
            <Stat label="Pending" value={referrals.pendingCount} />
          </div>
        </div>
      </div>

      <div className="mt-8">
        <h2 className="mb-4 font-display text-xl text-brand-textPrimary">
          Friends you've pulled in
        </h2>
        {referrals.entries.length === 0 ? (
          <div className="rounded-2xl border border-border bg-brand-surface p-6 text-sm text-brand-textSecondary">
            Nobody yet — share your link and they'll show up here.
          </div>
        ) : (
          <ul className="space-y-2">
            {referrals.entries.map((entry, idx) => (
              <li
                // index-based key because deleted entries collapse
                // to the literal string "deleted" which would
                // collide on dupes.
                key={`${entry.username}-${idx}`}
                className="flex items-center justify-between gap-4 rounded-xl border border-border bg-brand-surface px-4 py-3"
              >
                <div className="min-w-0">
                  <div
                    className={`font-display text-base ${
                      entry.displayIsDeleted ? 'text-brand-textSecondary' : 'text-brand-textPrimary'
                    }`}
                  >
                    {entry.displayIsDeleted ? 'deleted account' : `@${entry.username}`}
                  </div>
                  <div className="font-mono text-[11px] text-brand-textSecondary">
                    Joined {new Date(entry.joinedAt).toDateString()}
                  </div>
                </div>
                <div>
                  {entry.bonusPaid ? (
                    <span className="inline-flex items-center gap-1 rounded-full bg-brand-lime/10 px-3 py-1 font-mono text-[11px] uppercase tracking-wider text-brand-lime">
                      <CheckCircle2 className="h-3 w-3" />
                      paid
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 rounded-full bg-brand-surfaceElev px-3 py-1 font-mono text-[11px] uppercase tracking-wider text-brand-textSecondary">
                      <Clock className="h-3 w-3" />
                      {entry.completedFirstTrade ? 'processing' : 'awaiting first trade'}
                    </span>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
    </main>
  );
}

function Stat({
  label,
  value,
  accent,
}: {
  label: string;
  value: number;
  accent?: 'lime';
}) {
  const colorClass = accent === 'lime' ? 'text-brand-lime' : 'text-brand-textPrimary';
  return (
    <div className="rounded-md border border-border bg-brand-surfaceElev p-3 text-center">
      <div className="font-mono text-[10px] uppercase tracking-wider text-brand-textSecondary">
        {label}
      </div>
      <div className={`font-display text-xl font-bold ${colorClass}`}>{value}</div>
    </div>
  );
}
