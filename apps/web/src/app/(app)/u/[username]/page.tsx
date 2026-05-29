import { ProfileSectionSkeleton } from '@/app/(app)/u/[username]/_skeletons/profile-skeleton';
import { EquippedBadge } from '@/components/badges/EquippedBadge';
import { ProfileBadgeGallery } from '@/components/badges/ProfileBadgeGallery';
import { MonthlyStockUsageBar } from '@/components/profile/MonthlyStockUsageBar';
import { PublicProfileAvatar } from '@/components/profile/PublicProfileAvatar';
import { ReportButton } from '@/components/reports/ReportButton';
import { ProfileShareButton } from '@/components/sharing/ProfileShareButton';
import { api } from '@/lib/api';
import { siteOriginServer } from '@/lib/site-origin';
import { readableTextColor } from '@/lib/utils';
import {
  ApiError,
  type PublicProfile,
  type PublicUserStocksResponse,
  type PublicUserTradesResponse,
  formatDollars,
  formatPrice,
} from '@stockwars/api-client';
import { ArrowDownRight, ArrowUpRight, Sparkles } from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Suspense } from 'react';

export const dynamic = 'force-dynamic';

async function loadProfile(username: string): Promise<PublicProfile | null> {
  try {
    return await api.publicProfile(username);
  } catch (err) {
    if (err instanceof ApiError && err.status === 404) return null;
    throw err;
  }
}

async function loadStocks(username: string): Promise<PublicUserStocksResponse> {
  try {
    return await api.publicUserStocks(username);
  } catch (err) {
    // Profile loads first; an error on the supplementary stocks/
    // trades fetch shouldn't 404 the page. Surface an empty list.
    if (err instanceof ApiError) return { stocks: [] };
    throw err;
  }
}

async function loadTrades(username: string): Promise<PublicUserTradesResponse> {
  try {
    return await api.publicUserTrades(username);
  } catch (err) {
    if (err instanceof ApiError) return { trades: [] };
    throw err;
  }
}

export async function generateMetadata({
  params,
}: {
  params: { username: string };
}): Promise<Metadata> {
  const profile = await loadProfile(params.username);
  if (!profile) return { title: 'Trader not found — Stock Wars' };
  const canonical = `${siteOriginServer()}/u/${encodeURIComponent(profile.username)}`;
  const description = `${profile.stats.stocksCreated} stocks created · ${profile.stats.tradesMade} trades · joined ${new Date(profile.joinedAt).toDateString()}`;
  // og:image is auto-injected by Next from the colocated
  // `opengraph-image.tsx` — see s/[ticker]/page.tsx for the full
  // postmortem on why we don't override it manually. Short version:
  // Next builds the OG route at `/{seg}/opengraph-image-<hash>`,
  // and our manual URL omitted the hash, so link previewers 404'd
  // and fell back to the favicon. The colocated route has
  // `revalidate = 0`, so stats stay fresh on each fetch.
  return {
    title: `@${profile.username} on Stock Wars`,
    description,
    alternates: { canonical },
    openGraph: {
      title: `@${profile.username} on Stock Wars`,
      description,
      url: canonical,
      siteName: 'Stock Wars',
      type: 'profile',
    },
    twitter: {
      card: 'summary_large_image',
      title: `@${profile.username} on Stock Wars`,
      description,
    },
  };
}

export default async function PublicProfilePage({
  params,
}: {
  params: { username: string };
}) {
  // Phase 5a streaming: kick off all three fetches in parallel (same
  // wire-time as the prior Promise.all), but only await profile here.
  // Stocks + trades are passed into Suspense'd async children below
  // so the hero streams to the client the moment profile resolves —
  // typically ~200ms ahead of the slowest secondary fetch. Profile
  // itself is required for the hero and the notFound() short-circuit,
  // so it has to land before any HTML can render.
  const profilePromise = loadProfile(params.username);
  const stocksPromise = loadStocks(params.username);
  const tradesPromise = loadTrades(params.username);
  const profile = await profilePromise;
  if (!profile) notFound();

  const profileUrl = `${siteOriginServer()}/u/${encodeURIComponent(profile.username)}`;
  const netWorthCents = BigInt(profile.stats.netWorthCents);
  const weeklyPnl = BigInt(profile.stats.weeklyRealizedPnlCents);
  const weeklyPositive = weeklyPnl >= 0n;
  const initial = profile.username.charAt(0).toUpperCase();
  const joinedDate = new Date(profile.joinedAt);
  // VIP perk: the avatar circle inherits the user's chosen username
  // color when set, so the profile reads as branded everywhere their
  // handle shows up. Free users (and VIPs who haven't picked a color)
  // get the default lime.
  const avatarBg = profile.vipUsernameColor ?? '#C4FF00';
  const avatarFg = readableTextColor(avatarBg);

  return (
    <main className="container max-w-3xl py-10">
      {/* Hero card — bigger, with avatar and prominent net worth.
          The previous compact card buried the meaningful numbers
          inside a small rounded box; the new layout reads as a real
          profile, with the avatar carrying the brand color. */}
      <section className="overflow-hidden rounded-2xl border border-border bg-brand-surface">
        <div className="flex flex-wrap items-start gap-4 p-5 sm:gap-6 sm:p-8">
          <PublicProfileAvatar
            username={profile.username}
            initialImageUrl={profile.profileImageUrl}
            bgColor={avatarBg}
            fgColor={avatarFg}
            initial={initial}
          />
          <div className="min-w-0 flex-1">
            <div className="mb-1 flex flex-wrap items-center gap-2">
              <h1 className="min-w-0 break-words font-display text-2xl font-bold text-brand-textPrimary sm:text-4xl">
                @{profile.username}
              </h1>
              <EquippedBadge tier={profile.effectiveBadge} size="huge" />
            </div>
            <p className="font-mono text-xs text-brand-textSecondary">
              Joined{' '}
              {joinedDate.toLocaleDateString('en-US', {
                month: 'short',
                day: 'numeric',
                year: 'numeric',
              })}
            </p>
          </div>
          <div className="flex w-full shrink-0 items-center gap-2 sm:w-auto">
            <ProfileShareButton
              size="sm"
              anchor="right"
              username={profile.username}
              netWorthCents={netWorthCents}
              url={profileUrl}
            />
            <ReportButton
              size="sm"
              targetType="USER"
              targetId={profile.id}
              targetLabel={`@${profile.username}`}
            />
          </div>
        </div>
        {/* Stat row — primary metric (net worth) full-width with
            three secondary metrics underneath. Net worth gets the
            largest treatment because it's the single number that
            answers "how is this trader doing?". */}
        <div className="border-t border-border bg-brand-midnight/40 px-5 py-5 sm:px-8 sm:py-6">
          <div className="font-mono text-xs uppercase tracking-wider text-brand-textSecondary">
            Net worth
          </div>
          <div className="break-words font-display text-4xl font-bold text-brand-lime sm:text-5xl">
            {formatDollars(netWorthCents)}
          </div>
        </div>
        <div className="grid grid-cols-3 divide-x divide-border border-t border-border">
          <Stat
            label="P&L this week"
            value={`${weeklyPositive ? '+' : ''}${formatDollars(weeklyPnl, { compact: true })}`}
            accent={weeklyPositive ? 'up' : 'down'}
          />
          <Stat
            label="Stocks created"
            value={profile.stats.stocksCreated.toLocaleString('en-US')}
          />
          <Stat label="Trades made" value={profile.stats.tradesMade.toLocaleString('en-US')} />
        </div>
        <div className="border-t border-border px-5 py-5 sm:px-8">
          <MonthlyStockUsageBar usage={profile.monthlyStocks} />
        </div>
      </section>

      <ProfileBadgeGallery
        username={profile.username}
        ownedTiers={profile.prestigeBadges}
        initialEffective={profile.effectiveBadge}
        className="mt-8"
      />

      {/* Stocks created — Suspense-wrapped so the hero (already
          flushed above) doesn't wait on the secondary fetch. The
          empty state is intentionally absent: a brand-new user's
          profile shouldn't have an awkward "no stocks yet" panel
          padding it out. */}
      <Suspense fallback={<ProfileSectionSkeleton />}>
        <StocksSection
          username={profile.username}
          stocksCreated={profile.stats.stocksCreated}
          stocksPromise={stocksPromise}
        />
      </Suspense>

      <Suspense fallback={<ProfileSectionSkeleton />}>
        <TradesSection tradesPromise={tradesPromise} />
      </Suspense>
    </main>
  );
}

/**
 * Stocks-created list. Awaits the stocks promise that the page
 * kicked off in parallel with profile + trades, so the wire fetch
 * runs concurrently with the hero render. Suspense lets the hero
 * paint as soon as profile resolves, even if this is still in flight.
 */
async function StocksSection({
  username,
  stocksCreated,
  stocksPromise,
}: {
  username: string;
  stocksCreated: number;
  stocksPromise: Promise<PublicUserStocksResponse>;
}) {
  const stocksRes = await stocksPromise;
  if (stocksRes.stocks.length === 0) return null;
  return (
    <section className="mt-8">
      <div className="mb-4 flex items-center justify-between">
        <h2 className="font-display text-xl font-bold text-brand-textPrimary">
          Stocks by @{username}
        </h2>
        <span className="font-mono text-xs uppercase tracking-wider text-brand-textSecondary">
          {stocksCreated} total
        </span>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        {stocksRes.stocks.map((s) => (
          <Link
            key={s.ticker}
            href={`/s/${encodeURIComponent(s.ticker)}`}
            className="block rounded-xl border border-border bg-brand-surface p-4 transition-colors hover:border-brand-lime/40"
          >
            <div className="mb-1 flex items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="truncate font-display text-base text-brand-textPrimary">
                  {s.displayName}
                </div>
                <div className="font-mono text-[11px] text-brand-textSecondary">
                  ${s.ticker} · {s.holderCount} holder{s.holderCount === 1 ? '' : 's'}
                </div>
              </div>
              {s.listed ? (
                <span className="inline-flex items-center gap-1 rounded-full bg-brand-gold/15 px-2 py-0.5 font-mono text-[10px] uppercase tracking-wider text-brand-gold">
                  <Sparkles className="h-3 w-3" />
                  listed
                </span>
              ) : null}
            </div>
            <div className="font-mono text-xl text-brand-lime">
              {formatPrice(s.priceCentiCents)}
            </div>
            <div className="font-mono text-[11px] text-brand-textSecondary">
              market cap {formatDollars(s.marketCapCents, { compact: true })}
            </div>
          </Link>
        ))}
      </div>
    </section>
  );
}

/**
 * Recent activity feed. Same pattern as StocksSection — fetch ran
 * concurrently with profile; Suspense streams the section in when
 * it lands.
 */
async function TradesSection({
  tradesPromise,
}: {
  tradesPromise: Promise<PublicUserTradesResponse>;
}) {
  const tradesRes = await tradesPromise;
  if (tradesRes.trades.length === 0) return null;
  return (
    <section className="mt-8">
      <h2 className="mb-4 font-display text-xl font-bold text-brand-textPrimary">
        Recent activity
      </h2>
      <ul className="space-y-2">
        {tradesRes.trades.map((t) => {
          const isBuy = t.type === 'BUY';
          return (
            <li
              key={t.id}
              className="flex items-center justify-between gap-4 rounded-xl border border-border bg-brand-surface px-4 py-3"
            >
              <div className="flex min-w-0 items-center gap-3">
                <span
                  className={`inline-flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-full ${
                    isBuy ? 'bg-brand-up/10 text-brand-up' : 'bg-brand-down/10 text-brand-down'
                  }`}
                  aria-hidden="true"
                >
                  {isBuy ? (
                    <ArrowUpRight className="h-4 w-4" />
                  ) : (
                    <ArrowDownRight className="h-4 w-4" />
                  )}
                </span>
                <div className="min-w-0">
                  <Link
                    href={`/s/${encodeURIComponent(t.ticker)}`}
                    className="block truncate font-display text-base text-brand-textPrimary hover:text-brand-lime"
                  >
                    {isBuy ? 'Bought' : 'Sold'} {t.stockDisplayName}
                  </Link>
                  <div className="font-mono text-[11px] text-brand-textSecondary">
                    ${t.ticker} · {relativeTime(t.createdAt)}
                  </div>
                </div>
              </div>
              <div className="text-right">
                <div className="font-mono text-sm text-brand-textPrimary">
                  {formatDollars(t.totalCents, { compact: true })}
                </div>
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/**
 * Lightweight placeholder shown inside each Suspense boundary while
 * the secondary fetch is in flight. Matches the rough vertical
 * footprint of a populated section so the hero doesn't jump when
 * the real content streams in.
 */
function Stat({
  label,
  value,
  accent,
}: {
  label: string;
  value: string;
  accent?: 'lime' | 'up' | 'down';
}) {
  const colorClass =
    accent === 'lime'
      ? 'text-brand-lime'
      : accent === 'up'
        ? 'text-brand-up'
        : accent === 'down'
          ? 'text-brand-down'
          : 'text-brand-textPrimary';
  return (
    <div className="px-6 py-4">
      <div className="mb-1 font-mono text-[10px] uppercase tracking-wider text-brand-textSecondary">
        {label}
      </div>
      <div className={`font-display text-xl font-bold ${colorClass}`}>{value}</div>
    </div>
  );
}

/** Coarse relative-time formatter for the activity feed. Anything
 *  finer than minutes feels jittery on a server-rendered surface
 *  (clock skew between the server and the viewer's machine).
 *  Absolute date kicks in past 7 days. */
function relativeTime(iso: string): string {
  const t = new Date(iso).getTime();
  const diffSec = Math.max(0, Math.floor((Date.now() - t) / 1000));
  if (diffSec < 60) return 'just now';
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
  if (diffSec < 86_400) return `${Math.floor(diffSec / 3600)}h ago`;
  if (diffSec < 7 * 86_400) return `${Math.floor(diffSec / 86_400)}d ago`;
  return new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}
