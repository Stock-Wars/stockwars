'use client';

import { Button } from '@/components/ui/button';
import { siteOrigin } from '@/lib/site-origin';
import { useAuthedApi } from '@/lib/use-authed-api';
import { SignOutButton } from '@clerk/nextjs';
import { ApiError, type MeResponse, formatDollars } from '@stockwars/api-client';
import { Copy, ExternalLink, Settings as SettingsIcon } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useState } from 'react';

export function ProfileShell() {
  const api = useAuthedApi();
  const [me, setMe] = useState<MeResponse['user'] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    api
      .me()
      .then((res) => setMe(res.user))
      .catch((err) => {
        const message =
          err instanceof ApiError && err.status === 401
            ? 'Sign in to see your profile.'
            : 'Could not load your profile.';
        setError(message);
        console.error(err);
      });
  }, [api]);

  if (error) return <p className="container py-12 text-brand-down">{error}</p>;
  if (!me) return <p className="container py-12 text-brand-textSecondary">Loading…</p>;

  // Build from runtime origin so dev links resolve to localhost:3000
  // and prod links to https://stockwars.app — same code, no env check.
  const referralUrl = `${siteOrigin()}/r/${me.referralCode}`;

  async function copyReferral() {
    try {
      await navigator.clipboard.writeText(referralUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch (err) {
      console.error(err);
    }
  }

  return (
    <main className="container py-12">
      <div className="mb-8">
        <h1 className="font-display text-4xl font-bold text-brand-textPrimary">{me.username}</h1>
        <p className="font-mono text-xs text-brand-textSecondary">
          Joined {new Date(me.createdAt).toDateString()}
        </p>
      </div>
      <div className="grid gap-6 md:grid-cols-2">
        <div className="rounded-2xl border border-border bg-brand-surface p-6">
          <div className="mb-1 font-mono text-xs uppercase tracking-wider text-brand-textSecondary">
            Balance
          </div>
          <div className="mb-4 font-mono text-4xl font-bold text-brand-lime">
            {formatDollars(me.cashBalance)}
          </div>
          <div className="mb-1 font-mono text-xs uppercase tracking-wider text-brand-textSecondary">
            Streak
          </div>
          <div className="font-display text-2xl text-brand-textPrimary">Day {me.streakDays}</div>
        </div>
        <div className="rounded-2xl border border-border bg-brand-surface p-6">
          <div className="mb-1 font-mono text-xs uppercase tracking-wider text-brand-textSecondary">
            Your referral link
          </div>
          <div className="mb-4 break-all rounded-xl border border-border bg-brand-surfaceElev p-3 font-mono text-xs text-brand-textPrimary">
            {referralUrl}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button onClick={copyReferral} variant="outline" size="sm">
              <Copy className="mr-1 h-3.5 w-3.5" />
              {copied ? 'Copied' : 'Copy'}
            </Button>
            <Link
              href={`/u/${me.username}`}
              className="inline-flex items-center gap-1 font-mono text-xs text-brand-textSecondary hover:text-brand-textPrimary"
            >
              <ExternalLink className="h-3 w-3" />
              View public profile
            </Link>
          </div>
          <div className="mt-4 flex items-center justify-between font-mono text-xs text-brand-textSecondary">
            <span>{me.referralCount} referrals</span>
            <Link href="/refer" className="hover:text-brand-lime">
              Manage referrals →
            </Link>
          </div>
        </div>
      </div>
      <div className="mt-8 flex flex-wrap items-center gap-3">
        <Link href="/settings">
          <Button variant="outline">
            <SettingsIcon className="mr-1 h-4 w-4" />
            Settings
          </Button>
        </Link>
        <SignOutButton>
          <Button variant="ghost" className="text-brand-textSecondary">
            Sign out
          </Button>
        </SignOutButton>
      </div>
    </main>
  );
}
