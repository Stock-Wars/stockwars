import { ShareButton } from '@/components/sharing/ShareButton';
import { api } from '@/lib/api';
import { ogTimeBucket } from '@/lib/og-utils';
import { siteOriginServer } from '@/lib/site-origin';
import {
  ApiError,
  type PublicProfile,
  type PublicUserStocksResponse,
  type PublicUserTradesResponse,
  formatDollars,
  formatPrice,
} from '@stockwars/api-client';
import { ArrowDownRight, ArrowUpRight, CheckCircle2, Sparkles } from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';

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
  // Cache-bust the OG image via a `?v=` derived from the stat
  // bundle PLUS a `&t=` minute-bucket. The data hash covers
  // "stats changed"; the time bucket is the safety net for any
  // case where state moved that the hash doesn't track (username
  // change, etc.). The colocated route is force-dynamic and ignores
  // the params — they exist purely to make link-previewer caches
  // think the URL is new.
  const v = ogVersion(profile);
  const ogImage = `${canonical}/opengraph-image?v=${v}&t=${ogTimeBucket()}`;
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
      images: [
        { url: ogImage, width: 1200, height: 630, alt: `@${profile.username} on Stock Wars` },
      ],
    },
    twitter: {
      card: 'summary_large_image',
      title: `@${profile.username} on Stock Wars`,
      description,
      images: [ogImage],
    },
  };
}

/**
 * Derive a short cache-busting version string from a profile's
 * stat bundle. Same inputs → same output, so identical states get
 * a shared CDN cache hit; any meaningful change (net worth tick,
 * new trade, new stock created) flips the bucket.
 */
function ogVersion(profile: PublicProfile): string {
  // Tail of net worth + weekly P&L + counts. Hex-ish so it's URL-
  // safe and short. Using BigInt math means no precision loss on
  // large balances.
  const nw = BigInt(profile.stats.netWorthCents).toString(36);
  const wp = BigInt(profile.stats.weeklyRealizedPnlCents).toString(36);
  return `${nw}-${wp}-${profile.stats.stocksCreated}-${profile.stats.tradesMade}`;
}

export default async function PublicProfilePage({
  params,
}: {
  params: { username: string };
}) {
  const [profile, stocksRes, tradesRes] = await Promise.all([
    loadProfile(params.username),
    loadStocks(params.username),
    loadTrades(params.username),
  ]);
  if (!profile) notFound();

  const profileUrl = `${siteOriginServer()}/u/${encodeURIComponent(profile.username)}`;
  const netWorthCents = BigInt(profile.stats.netWorthCents);
  const weeklyPnl = BigInt(profile.stats.weeklyRealizedPnlCents);
  const weeklyPositive = weeklyPnl >= 0n;
  const initial = profile.username.charAt(0).toUpperCase();
  const joinedDate = new Date(profile.joinedAt);

  return (
    <main className="container max-w-3xl py-10">
      {/* Hero card — bigger, with avatar and prominent net worth.
          The previous compact card buried the meaningful numbers
          inside a small rounded box; the new layout reads as a real
          profile, with the avatar carrying the brand color. */}
      <section className="overflow-hidden rounded-2xl border border-border bg-brand-surface">
        <div className="flex items-start gap-6 p-8">
          <div
            className="flex h-24 w-24 flex-shrink-0 items-center justify-center rounded-full bg-brand-lime font-display text-5xl font-bold text-brand-midnight"
            aria-hidden="true"
          >
            {initial}
          </div>
          <div className="min-w-0 flex-1">
            <div className="mb-1 flex flex-wrap items-center gap-2">
              <h1 className="font-display text-4xl font-bold text-brand-textPrimary">
                @{profile.username}
              </h1>
              {profile.claimed ? (
                <span
                  title="Verified — has email on file"
                  className="inline-flex items-center gap-1 rounded-full bg-brand-lime/10 px-2 py-0.5 font-mono text-xs text-brand-lime"
                >
                  <CheckCircle2 className="h-3 w-3" />
                  verified
                </span>
              ) : null}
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
          <ShareButton
            size="sm"
            anchor="right"
            message={{
              context: 'profile',
              data: {
                username: profile.username,
                netWorthCents,
                url: profileUrl,
              },
            }}
          />
        </div>
        {/* Stat row — primary metric (net worth) full-width with
            three secondary metrics underneath. Net worth gets the
            largest treatment because it's the single number that
            answers "how is this trader doing?". */}
        <div className="border-t border-border bg-brand-midnight/40 px-8 py-6">
          <div className="font-mono text-xs uppercase tracking-wider text-brand-textSecondary">
            Net worth
          </div>
          <div className="font-display text-5xl font-bold text-brand-lime">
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
      </section>

      {/* Stocks created — only renders when the user has any. The
          empty state is intentionally absent: a brand-new user's
          profile shouldn't have an awkward "no stocks yet" panel
          padding it out. */}
      {stocksRes.stocks.length > 0 ? (
        <section className="mt-8">
          <div className="mb-4 flex items-center justify-between">
            <h2 className="font-display text-xl font-bold text-brand-textPrimary">
              Stocks by @{profile.username}
            </h2>
            <span className="font-mono text-xs uppercase tracking-wider text-brand-textSecondary">
              {profile.stats.stocksCreated} total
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
      ) : null}

      {tradesRes.trades.length > 0 ? (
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
      ) : null}
    </main>
  );
}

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
