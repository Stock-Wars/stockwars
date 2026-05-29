'use client';

import { PortfolioSkeleton } from '@/app/(app)/portfolio/_skeletons/portfolio-skeleton';
import { InfoTooltip } from '@/components/info-tooltip';
import { ShareButton } from '@/components/sharing/ShareButton';
import { useAppSession } from '@/components/shell/AppSessionProvider';
import { StockImage } from '@/components/stocks/StockImage';
import { StreakCard } from '@/components/streak-card';
import { Button } from '@/components/ui/button';
import { siteOrigin } from '@/lib/site-origin';
import { cn } from '@/lib/utils';
import type { PortfolioResponse } from '@stockwars/api-client';
import { formatDollars, formatPrice } from '@stockwars/api-client';
import { ArrowUpRight, Copy, Sparkles, TrendingDown, TrendingUp, Wallet } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';

/**
 * Portfolio dashboard.
 *
 * Three sections, top → bottom:
 *
 *   1. Hero — username + share button, headline net worth in lime,
 *      and a stat strip with cash / holdings value / total
 *      unrealized P&L pulled from the holdings array. Owns the
 *      visual weight of the page.
 *   2. Side rail — Quick actions + Streak. Sits in a 2-col grid
 *      under the hero on desktop, stacks on mobile.
 *   3. Holdings — rich cards (one per stock) with the StockImage
 *      tile, display name, ticker, shares, market value, and the
 *      per-position unrealized P&L in both dollars and percent.
 *      A horizontal allocation bar above the cards visualises each
 *      holding's share of the total holdings value, so the user
 *      can read concentration at a glance.
 *
 * Reads everything from `AppSessionProvider`; no per-page fetch.
 */
export function PortfolioBoard() {
  const { state, reload } = useAppSession();

  if (state.kind === 'loading') return <PortfolioSkeleton />;
  if (state.kind === 'error') {
    return (
      <div className="container py-16">
        <p className="text-brand-down">{state.message}</p>
      </div>
    );
  }
  if (state.kind !== 'ready') return null;

  const { user: me, portfolio } = state;

  const cashBigInt = BigInt(portfolio.cashBalanceCents);
  const holdingsValueBigInt = BigInt(portfolio.holdingsValueCents);
  const netWorthBigInt = BigInt(portfolio.netWorthCents);

  // Sum unrealized across every position. The portfolio response
  // already carries per-holding `unrealizedCents` — we just fold it
  // into one headline number for the stat strip.
  const totalUnrealized = portfolio.holdings.reduce(
    (acc, h) => acc + BigInt(h.unrealizedCents),
    0n,
  );
  const unrealizedPositive = totalUnrealized >= 0n;

  // Allocation share = market value / total holdings value. Skipped
  // entirely when the user has no holdings (we render the empty
  // state instead).
  const allocations = portfolio.holdings
    .map((h) => ({
      holding: h,
      pct:
        holdingsValueBigInt > 0n
          ? Number((BigInt(h.marketValueCents) * 10_000n) / holdingsValueBigInt) / 100
          : 0,
    }))
    .sort((a, b) => b.pct - a.pct);

  return (
    <div className="container max-w-5xl py-10">
      <HeroCard
        username={me.username}
        netWorthBigInt={netWorthBigInt}
        cashBigInt={cashBigInt}
        holdingsBigInt={holdingsValueBigInt}
        totalUnrealized={totalUnrealized}
        unrealizedPositive={unrealizedPositive}
      />

      <div className="mt-6 grid gap-6 md:grid-cols-2">
        <QuickActions />
        <StreakCard
          initialStreakDays={me.streakDays}
          initialBalanceCents={portfolio.cashBalanceCents}
          initialLastClaimAt={me.lastDailyClaimAt}
          onClaimed={() => {
            void reload();
          }}
        />
      </div>

      <section className="mt-8 overflow-hidden rounded-2xl border border-border bg-brand-surface">
        <header className="flex flex-wrap items-baseline justify-between gap-3 border-b border-border px-6 py-5">
          <div>
            <h2 className="font-display text-lg text-brand-textPrimary">Your holdings</h2>
            <p className="mt-0.5 font-mono text-[11px] uppercase tracking-wider text-brand-textSecondary">
              {portfolio.holdings.length} position
              {portfolio.holdings.length === 1 ? '' : 's'} ·{' '}
              {formatDollars(holdingsValueBigInt, { compact: true })} total
            </p>
          </div>
          <Link
            href="/markets"
            className="inline-flex items-center gap-1 rounded-full border border-border bg-brand-midnight px-3 py-1.5 font-mono text-[10px] uppercase tracking-wider text-brand-textPrimary transition-colors hover:border-brand-lime hover:text-brand-lime"
          >
            <ArrowUpRight size={11} strokeWidth={2.5} />
            Find more
          </Link>
        </header>

        {portfolio.holdings.length === 0 ? (
          <EmptyHoldings />
        ) : (
          <>
            <AllocationBar allocations={allocations} />
            <ul className="grid gap-3 p-4 sm:grid-cols-2">
              {allocations.map(({ holding, pct }) => (
                <HoldingCard key={holding.holding.id} h={holding} pct={pct} />
              ))}
            </ul>
          </>
        )}
      </section>

      <AccountCard
        accountClaimedAt={me.accountClaimedAt}
        referralCode={me.referralCode}
        username={me.username}
        netWorthBigInt={netWorthBigInt}
      />
    </div>
  );
}

// ---------------------------------------------------------------------------
// Hero
// ---------------------------------------------------------------------------

function HeroCard({
  username,
  netWorthBigInt,
  cashBigInt,
  holdingsBigInt,
  totalUnrealized,
  unrealizedPositive,
}: {
  username: string;
  netWorthBigInt: bigint;
  cashBigInt: bigint;
  holdingsBigInt: bigint;
  totalUnrealized: bigint;
  unrealizedPositive: boolean;
}) {
  return (
    <section className="relative overflow-hidden rounded-3xl border border-border bg-brand-surface p-6 md:p-8">
      {/* Subtle diagonal lime sheen — same brand trick the OG cards
          use. Behind the content (`-z-10`) so the foreground reads
          on top with no extra contrast handling. */}
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0 -z-10"
        style={{
          background:
            'linear-gradient(135deg, rgba(196,255,0,0.10) 0%, transparent 45%, transparent 100%)',
        }}
      />
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="font-mono text-[10px] uppercase tracking-[0.3em] text-brand-textSecondary">
            Portfolio
          </p>
          <h1 className="mt-1 font-display text-2xl font-bold text-brand-textPrimary md:text-3xl">
            {username}
          </h1>
        </div>
        <ShareButton
          size="md"
          anchor="right"
          message={{
            context: 'profile',
            data: {
              username,
              netWorthCents: netWorthBigInt,
              url: `${siteOrigin()}/u/${encodeURIComponent(username)}`,
              isSelf: true,
            },
          }}
        />
      </div>

      <div className="mt-6 flex flex-wrap items-baseline gap-3">
        <span className="font-mono text-[10px] uppercase tracking-[0.3em] text-brand-textSecondary">
          Net worth
        </span>
        <InfoTooltip content="Your cash plus what your holdings would be worth if you sold them right now." />
      </div>
      <div className="mt-1 break-words font-display text-5xl font-bold leading-none text-brand-lime md:text-6xl">
        {formatDollars(netWorthBigInt)}
      </div>

      <div className="mt-6 grid gap-3 sm:grid-cols-3">
        <StatTile
          icon={<Wallet size={14} className="text-brand-textSecondary" />}
          label="Cash"
          value={formatDollars(cashBigInt, { compact: true })}
        />
        <StatTile
          icon={<Sparkles size={14} className="text-brand-textSecondary" />}
          label="Holdings"
          value={formatDollars(holdingsBigInt, { compact: true })}
        />
        <StatTile
          icon={
            unrealizedPositive ? (
              <TrendingUp size={14} className="text-brand-up" />
            ) : (
              <TrendingDown size={14} className="text-brand-down" />
            )
          }
          label="Unrealized P&L"
          value={`${unrealizedPositive ? '+' : ''}${formatDollars(totalUnrealized, { compact: true })}`}
          valueClass={unrealizedPositive ? 'text-brand-up' : 'text-brand-down'}
        />
      </div>
    </section>
  );
}

function StatTile({
  icon,
  label,
  value,
  valueClass,
}: {
  icon: React.ReactNode;
  label: string;
  value: string;
  valueClass?: string;
}) {
  return (
    <div className="rounded-xl border border-border bg-brand-midnight/50 px-4 py-3">
      <div className="flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-wider text-brand-textSecondary">
        {icon}
        <span>{label}</span>
      </div>
      <div className={cn('mt-1 truncate font-mono text-xl text-brand-textPrimary', valueClass)}>
        {value}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Quick actions
// ---------------------------------------------------------------------------

function QuickActions() {
  return (
    <div className="flex flex-col gap-3 rounded-2xl border border-border bg-brand-surface p-6">
      <div className="font-mono text-[10px] uppercase tracking-[0.3em] text-brand-textSecondary">
        Quick actions
      </div>
      <Link href="/markets">
        <Button variant="outline" className="w-full font-display">
          Browse stocks
        </Button>
      </Link>
      <Link href="/create">
        <Button className="w-full font-display">Create a stock</Button>
      </Link>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Allocation bar
// ---------------------------------------------------------------------------

function AllocationBar({
  allocations,
}: {
  allocations: ReadonlyArray<{ holding: PortfolioResponse['holdings'][number]; pct: number }>;
}) {
  // Cap labels at top-3 so a long tail of 1% slivers doesn't ruin
  // the read. Anything below 4% just renders as a colored segment
  // without a label.
  return (
    <div className="border-b border-border bg-brand-midnight/30 px-6 py-4">
      <p className="mb-2 font-mono text-[10px] uppercase tracking-wider text-brand-textSecondary">
        Allocation
      </p>
      <div className="flex h-3 overflow-hidden rounded-full bg-brand-midnight">
        {allocations.map(({ holding, pct }, i) => (
          <div
            key={holding.holding.id}
            style={{
              width: `${pct}%`,
              backgroundColor: holding.stock.customColorPrimary ?? PALETTE[i % PALETTE.length],
            }}
            title={`$${holding.stock.ticker} · ${pct.toFixed(1)}%`}
          />
        ))}
      </div>
      <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1 font-mono text-[10px] text-brand-textSecondary">
        {allocations.slice(0, 4).map(({ holding, pct }, i) => (
          <span key={holding.holding.id} className="inline-flex items-center gap-1.5">
            <span
              aria-hidden
              className="inline-block h-2 w-2 rounded-full"
              style={{
                backgroundColor: holding.stock.customColorPrimary ?? PALETTE[i % PALETTE.length],
              }}
            />
            <span className="text-brand-textPrimary">${holding.stock.ticker}</span>
            <span>{pct.toFixed(1)}%</span>
          </span>
        ))}
        {allocations.length > 4 ? (
          <span className="inline-flex items-center gap-1.5">
            <span aria-hidden className="inline-block h-2 w-2 rounded-full bg-border" />
            <span>{allocations.length - 4} more</span>
          </span>
        ) : null}
      </div>
    </div>
  );
}

// Fallback palette for stocks that don't carry a custom color. Picked
// to read distinctly side-by-side in the allocation bar without
// fighting the lime brand accent.
const PALETTE = ['#34D399', '#60A5FA', '#FBBF24', '#F87171', '#A855F7', '#22D3EE', '#F472B6'];

// ---------------------------------------------------------------------------
// Holding card
// ---------------------------------------------------------------------------

function HoldingCard({
  h,
  pct,
}: {
  h: PortfolioResponse['holdings'][number];
  pct: number;
}) {
  const unrealized = BigInt(h.unrealizedCents);
  const positive = unrealized >= 0n;
  const marketValue = BigInt(h.marketValueCents);
  // Unrealized % over cost basis. Avg cost is centi-cents, shares is
  // a string-encoded BigInt — convert to cents-per-share for the math.
  const shares = BigInt(h.holding.shares);
  const avgCostCenti = BigInt(h.holding.avgCostCentiCents);
  const costBasisCents = (avgCostCenti * shares) / 100n;
  const pctReturn = costBasisCents > 0n ? Number((unrealized * 10_000n) / costBasisCents) / 100 : 0;

  return (
    <li>
      <Link
        href={`/s/${h.stock.ticker}`}
        className="group block rounded-xl border border-border bg-brand-midnight/40 p-4 transition-colors hover:border-brand-lime/40 hover:bg-brand-midnight/70"
      >
        <div className="flex items-start gap-3">
          <StockImage
            ticker={h.stock.ticker}
            customImageUrl={h.stock.customImageUrl}
            customColorPrimary={h.stock.customColorPrimary}
            customColorAccent={h.stock.customColorAccent}
            size={44}
          />
          <div className="min-w-0 flex-1">
            <div className="flex items-baseline gap-2">
              <p className="truncate font-display text-base font-bold text-brand-textPrimary">
                {h.stock.displayName}
              </p>
              <span className="font-mono text-[11px] uppercase tracking-wider text-brand-textSecondary">
                ${h.stock.ticker}
              </span>
            </div>
            <p className="mt-0.5 truncate font-mono text-[11px] text-brand-textSecondary">
              {h.holding.shares} sh · avg {formatPrice(h.holding.avgCostCentiCents)}
            </p>
          </div>
        </div>

        <div className="mt-3 flex items-end justify-between gap-3 border-t border-border/60 pt-3">
          <div>
            <p className="font-mono text-[10px] uppercase tracking-wider text-brand-textSecondary">
              Market value
            </p>
            <p className="font-mono text-base text-brand-textPrimary">
              {formatDollars(marketValue)}
            </p>
            <p className="mt-0.5 font-mono text-[10px] text-brand-textSecondary">
              {pct.toFixed(1)}% of holdings
            </p>
          </div>
          <div className="text-right">
            <p className="font-mono text-[10px] uppercase tracking-wider text-brand-textSecondary">
              Unrealized
            </p>
            <p
              className={cn('font-mono text-base', positive ? 'text-brand-up' : 'text-brand-down')}
            >
              {positive ? '+' : ''}
              {formatDollars(unrealized)}
            </p>
            <p
              className={cn(
                'mt-0.5 font-mono text-[10px]',
                positive ? 'text-brand-up/80' : 'text-brand-down/80',
              )}
            >
              {positive ? '+' : ''}
              {pctReturn.toFixed(2)}%
            </p>
          </div>
        </div>
      </Link>
    </li>
  );
}

// ---------------------------------------------------------------------------
// Empty state
// ---------------------------------------------------------------------------

function EmptyHoldings() {
  return (
    <div className="px-6 py-12 text-center">
      <p className="mx-auto max-w-md font-body text-sm text-brand-textSecondary">
        No positions yet — your starter cash is sitting in the wallet. Pick a stock to ride or
        launch your own.
      </p>
      <div className="mt-4 flex justify-center gap-2">
        <Link href="/markets">
          <Button variant="outline" className="font-display">
            Browse stocks
          </Button>
        </Link>
        <Link href="/create">
          <Button className="font-display">Launch one</Button>
        </Link>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Account footer
// ---------------------------------------------------------------------------

function AccountCard({
  accountClaimedAt,
  referralCode,
  username,
  netWorthBigInt,
}: {
  accountClaimedAt: string | null;
  referralCode: string;
  username: string;
  netWorthBigInt: bigint;
}) {
  const [copied, setCopied] = useState(false);
  const referralUrl = `${siteOrigin()}/r/${encodeURIComponent(referralCode)}`;

  async function copyReferral() {
    if (typeof navigator === 'undefined' || !navigator.clipboard) return;
    try {
      await navigator.clipboard.writeText(referralUrl);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      // Clipboard write blocked (perms, insecure context, etc) — fall
      // back to the /refer page which has a copy button + share sheet.
    }
  }

  return (
    <section className="mt-8 rounded-2xl border border-border bg-brand-surface p-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="font-mono text-[10px] uppercase tracking-[0.3em] text-brand-textSecondary">
            Account
          </p>
          <p className="mt-1 font-body text-sm text-brand-textPrimary">
            {accountClaimedAt
              ? 'Signed up'
              : 'Guest — sign up from settings to save your progress.'}
          </p>
          <p className="mt-3 font-mono text-[10px] uppercase tracking-wider text-brand-textSecondary">
            Referral code
          </p>
          <div className="mt-1 flex items-center gap-2">
            <span className="font-mono text-sm text-brand-textPrimary">{referralCode}</span>
            <button
              type="button"
              onClick={copyReferral}
              className="inline-flex items-center gap-1 rounded-full border border-border bg-brand-midnight px-2 py-1 font-mono text-[10px] uppercase tracking-wider text-brand-textSecondary transition-colors hover:border-brand-lime hover:text-brand-lime"
            >
              <Copy size={10} strokeWidth={2.5} />
              {copied ? 'Copied' : 'Copy link'}
            </button>
          </div>
          <p className="mt-2 max-w-md font-body text-xs text-brand-textSecondary">
            Share with a friend. You both get $5,000 in-game when they make their first trade.
          </p>
        </div>
        <div className="flex shrink-0 flex-col items-end gap-2">
          <ShareButton
            size="sm"
            anchor="right"
            message={{
              context: 'profile',
              data: {
                username,
                netWorthCents: netWorthBigInt,
                url: referralUrl,
                isSelf: true,
              },
            }}
          />
          <Link
            href="/refer"
            className="font-mono text-[10px] uppercase tracking-wider text-brand-lime hover:underline"
          >
            Manage referrals →
          </Link>
        </div>
      </div>
    </section>
  );
}
