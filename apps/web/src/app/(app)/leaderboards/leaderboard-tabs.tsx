'use client';

import { LeaderboardRowsSkeleton } from '@/app/(app)/leaderboards/_skeletons/leaderboards-skeleton';
import { useAppPromo } from '@/components/app-promo/AppPromoProvider';
import { EquippedBadge } from '@/components/badges/EquippedBadge';
import { StyledUsername } from '@/components/cosmetics/StyledUsername';
import { ResetCountdown } from '@/components/leaderboards/reset-countdown';
import { type PodiumEntry, TopThreePodium } from '@/components/leaderboards/top-three-podium';
import { OrbitLoaderMini } from '@/components/orbit-loader';
import { ShareButton } from '@/components/sharing/ShareButton';
import { useAppSession } from '@/components/shell/AppSessionProvider';
import { usePageTitle } from '@/components/shell/PageHeaderContext';
import { Button } from '@/components/ui/button';
import { type ClanSort, type LeaderboardTab, useLeaderboard } from '@/hooks/use-leaderboard';
import { siteOrigin } from '@/lib/site-origin';
import { type LeaderboardPeriod, formatDollars, formatPrice } from '@stockwars/api-client';
import Link from 'next/link';
import { usePostHog } from 'posthog-js/react';
import { useEffect, useState } from 'react';

/**
 * Fire the "get the app" interstitial the first time the viewer
 * spots their own row on a Traders / Creators board. Reads
 * `userId` off whatever row shape the board passed in, falling back
 * to a no-op for boards that don't carry one (Stocks, Clans). The
 * provider gates re-fires across navigations.
 */
function useViewerInLeaderboardPromo(rows: Array<{ userId?: string }>) {
  const { state: session } = useAppSession();
  const appPromo = useAppPromo();
  useEffect(() => {
    if (session.kind !== 'ready') return;
    const myId = session.user.id;
    if (rows.some((r) => r.userId === myId)) {
      appPromo.triggerModal('leaderboard_appearance');
    }
  }, [rows, session, appPromo]);
}

// Phase 4 follow-up: the formerly-separate Gainers / Losers /
// Priciest tabs were folded into one Stocks tab. The unified
// ranking is a composite of current price + weekly bps so
// expensive AND gaining stocks both surface to the top, while
// losers naturally sort lower.
const TABS: Array<{ key: LeaderboardTab; label: string }> = [
  { key: 'traders', label: 'Traders' },
  { key: 'creators', label: 'Creators' },
  { key: 'stocks', label: 'Stocks' },
  { key: 'clans', label: 'Clans' },
];

// Clans tab is current-state (member counts + summed net worth) and
// has its own sub-toggle, so it's deliberately excluded from the
// period-aware set.
const PERIOD_AWARE_TABS = new Set<LeaderboardTab>(['traders', 'creators', 'stocks']);

const CLAN_SORTS: Array<{ key: ClanSort; label: string }> = [
  { key: 'members', label: 'Most members' },
  { key: 'networth', label: 'Highest net worth' },
];

const PERIOD_TABS: Array<{ key: LeaderboardPeriod; label: string }> = [
  { key: 'all_time', label: 'All time' },
  { key: 'weekly', label: 'This week' },
];

/**
 * Leaderboard tabs root. `initialTab` lets the parent route pick the
 * default tab — `/leaderboards` keeps the historical `traders`
 * default while `/leaderboards/<category>` lands directly on that
 * category, so its share URL produces a category-scoped OG card.
 */
export function LeaderboardTabs({
  initialTab = 'traders',
}: {
  initialTab?: LeaderboardTab;
}) {
  usePageTitle('Leaderboards');
  const [tab, setTab] = useState<LeaderboardTab>(initialTab);
  // Period applies to all 3 boards now (Phase 4 follow-up). Default
  // is all-time so a fresh page load shows the most established
  // standings rather than what's likely an empty week.
  const [period, setPeriod] = useState<LeaderboardPeriod>('all_time');
  const [clanSort, setClanSort] = useState<ClanSort>('members');
  const isWeekly = period === 'weekly';
  const posthog = usePostHog();
  // Fire `leaderboard_viewed` whenever the active (tab, period) pair
  // changes — including the initial mount. PostHog dedupes by event
  // payload via its standard funnels, so the same combo viewed twice
  // is fine; what we want is the funnel signal of which board people
  // actually look at.
  useEffect(() => {
    posthog?.capture('leaderboard_viewed', { category: tab, period });
  }, [posthog, tab, period]);

  return (
    <main className="container py-8">
      <div className="mb-6 flex items-center justify-between gap-4">
        <h1 className="font-display text-4xl font-bold text-brand-textPrimary">Leaderboards</h1>
        {/* Whole-board share. Distinct from the per-row buttons —
            this one shares the leaderboards page itself. Deep-links
            into the category-scoped subroute (`/leaderboards/<tab>`)
            so the OG card the previewer fetches is filtered to just
            the board the sender was looking at — earlier this shared
            `/leaderboards`, whose OG packed all three boards into
            one tile and read as crowded. */}
        <ShareButton
          size="sm"
          anchor="right"
          message={{
            context: 'leaderboard',
            data: {
              rank: 0,
              category: tab,
              url: `${siteOrigin()}/leaderboards/${tab}`,
            },
          }}
        />
      </div>

      <div className="mb-4 flex flex-wrap items-center gap-2">
        <div className="inline-flex overflow-hidden rounded-md border border-border">
          {TABS.map((t) => (
            <button
              key={t.key}
              type="button"
              onClick={() => setTab(t.key)}
              className={`px-4 py-2 font-mono text-xs uppercase tracking-wider transition-colors ${
                tab === t.key
                  ? 'bg-brand-lime text-brand-midnight'
                  : 'text-brand-textSecondary hover:bg-brand-surfaceElev hover:text-brand-textPrimary'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
        {PERIOD_AWARE_TABS.has(tab) ? (
          <div className="inline-flex overflow-hidden rounded-md border border-border">
            {PERIOD_TABS.map((p) => (
              <button
                key={p.key}
                type="button"
                onClick={() => setPeriod(p.key)}
                className={`px-3 py-2 font-mono text-[10px] uppercase tracking-wider transition-colors ${
                  period === p.key
                    ? 'bg-brand-textPrimary/10 text-brand-textPrimary'
                    : 'text-brand-textSecondary hover:bg-brand-surfaceElev hover:text-brand-textPrimary'
                }`}
              >
                {p.label}
              </button>
            ))}
          </div>
        ) : null}
        {tab === 'clans' ? (
          <div className="inline-flex overflow-hidden rounded-md border border-border">
            {CLAN_SORTS.map((s) => (
              <button
                key={s.key}
                type="button"
                onClick={() => setClanSort(s.key)}
                className={`px-3 py-2 font-mono text-[10px] uppercase tracking-wider transition-colors ${
                  clanSort === s.key
                    ? 'bg-brand-textPrimary/10 text-brand-textPrimary'
                    : 'text-brand-textSecondary hover:bg-brand-surfaceElev hover:text-brand-textPrimary'
                }`}
              >
                {s.label}
              </button>
            ))}
          </div>
        ) : null}
        {/* Countdown lives next to the period toggle so it reads
            as part of the "this week" affordance — same row, only
            visible when weekly is the active period AND the tab
            is period-aware. */}
        {isWeekly && PERIOD_AWARE_TABS.has(tab) ? <ResetCountdown /> : null}
      </div>

      {tab === 'traders' ? (
        <TradersBoard period={period} />
      ) : tab === 'creators' ? (
        <CreatorsBoard period={period} />
      ) : tab === 'stocks' ? (
        <StocksBoard period={period} />
      ) : (
        <ClansBoard sort={clanSort} />
      )}
    </main>
  );
}

function ClansBoard({ sort }: { sort: ClanSort }) {
  const { state, loadMore } = useLeaderboard('clans', 'all_time', sort);
  if (state.loading && state.rows.length === 0) {
    return <LeaderboardRowsSkeleton />;
  }
  if (state.error && state.rows.length === 0) {
    return <p className="text-brand-down">{state.error}</p>;
  }
  if (state.rows.length === 0) {
    return <p className="text-brand-textSecondary">No clans yet.</p>;
  }
  return (
    <>
      <ul className="space-y-2">
        {state.rows.map((c) => (
          <li
            key={c.clanId}
            className="flex items-center justify-between rounded-xl border border-border bg-brand-surface px-4 py-3"
          >
            <div className="flex items-center gap-4">
              <span className="w-8 font-mono text-sm text-brand-textSecondary">{c.rank}</span>
              {c.imageUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={c.imageUrl} alt="" className="h-10 w-10 rounded-lg object-cover" />
              ) : (
                <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-brand-surfaceElev font-display text-brand-lime">
                  {c.name.charAt(0).toUpperCase()}
                </div>
              )}
              <Link
                href={`/clans/${c.slug}`}
                className="font-display text-base text-brand-textPrimary hover:text-brand-lime"
              >
                {c.name}
              </Link>
            </div>
            <div className="flex items-center gap-3">
              <div className="text-right">
                <div className="font-mono text-sm text-brand-textPrimary">
                  {sort === 'members'
                    ? `${c.memberCount} members`
                    : formatDollars(c.totalNetWorthCents)}
                </div>
                <div className="font-mono text-[10px] uppercase tracking-wider text-brand-textSecondary">
                  {sort === 'members'
                    ? `net worth ${formatDollars(c.totalNetWorthCents, { compact: true })}`
                    : `${c.memberCount} members`}
                </div>
              </div>
              {c.rank <= 10 ? (
                <ShareButton
                  variant="icon"
                  size="sm"
                  anchor="right"
                  message={{
                    context: 'clan',
                    data: {
                      slug: c.slug,
                      name: c.name,
                      memberCount: c.memberCount,
                      url: `${siteOrigin()}/clans/${c.slug}`,
                    },
                  }}
                />
              ) : null}
            </div>
          </li>
        ))}
      </ul>
      {state.hasMore && (
        <Button className="mt-4" onClick={loadMore} disabled={state.loading}>
          Load more
        </Button>
      )}
    </>
  );
}

function TradersBoard({ period }: { period: LeaderboardPeriod }) {
  const { state, loadMore } = useLeaderboard('traders', period);
  useViewerInLeaderboardPromo(state.rows);
  if (state.loading && state.rows.length === 0) {
    return <LeaderboardRowsSkeleton />;
  }
  if (state.error && state.rows.length === 0) {
    return <p className="text-brand-down">{state.error}</p>;
  }
  if (state.rows.length === 0) {
    return (
      <p className="text-brand-textSecondary">
        No traders yet this {period === 'weekly' ? 'week' : 'period'}.
      </p>
    );
  }
  const isWeekly = period === 'weekly';
  // Weekly: rank + display by money gained this week (delta net
  // worth from the start-of-week snapshot). All-time: rank + display
  // by current net worth. The two metrics are intentionally
  // different — they answer different questions — so the period
  // toggle is meaningful, not just a relabel of the same data.
  // Share message helper — same shape for podium + rows so the
  // leaderboard-share template (`i'm #N on the X leaderboard`)
  // points at the same destination URL regardless of where the
  // button was clicked. Category label is human-friendly because
  // it surfaces in the share text.
  const traderShare = (r: { rank: number; username: string }) => ({
    context: 'leaderboard' as const,
    data: {
      rank: r.rank,
      category: 'traders',
      username: r.username,
      url: `${siteOrigin()}/u/${encodeURIComponent(r.username)}`,
    },
  });
  const podium: PodiumEntry[] = state.rows.slice(0, 3).map((r) => ({
    key: r.userId,
    title: (
      <Link
        href={`/u/${encodeURIComponent(r.username)}`}
        className="inline-flex flex-wrap items-center gap-1.5"
      >
        <StyledUsername
          username={r.username}
          color={r.vipUsernameColor}
          glow={r.vipUsernameGlow}
          profileImageUrl={r.profileImageUrl}
        />
        <EquippedBadge tier={r.effectiveBadge} size="medium" />
      </Link>
    ),
    subtitle: isWeekly ? `Net worth ${formatDollars(r.netWorthCents)}` : 'Cash + holdings',
    primaryLabel: isWeekly ? 'Gained this week' : 'Net worth',
    primary: formatDollars(isWeekly ? (r.weekGainCents ?? '0') : r.netWorthCents),
    actions: <ShareButton variant="icon" size="sm" anchor="right" message={traderShare(r)} />,
  }));
  return (
    <>
      <TopThreePodium entries={podium} />
      <ul className="space-y-2">
        {state.rows.slice(3).map((r) => (
          <li
            key={r.userId}
            className="flex items-center justify-between rounded-xl border border-border bg-brand-surface px-4 py-3"
          >
            <div className="flex items-center gap-4">
              <span className="w-8 font-mono text-sm text-brand-textSecondary">{r.rank}</span>
              <Link
                href={`/u/${encodeURIComponent(r.username)}`}
                className="inline-flex flex-wrap items-center gap-1.5 font-display text-base text-brand-textPrimary hover:text-brand-lime"
              >
                <StyledUsername
                  username={r.username}
                  color={r.vipUsernameColor}
                  glow={r.vipUsernameGlow}
                  profileImageUrl={r.profileImageUrl}
                />
                <EquippedBadge tier={r.effectiveBadge} size="small" />
              </Link>
            </div>
            <div className="flex items-center gap-3">
              <div className="text-right">
                <div className="font-mono text-sm text-brand-textPrimary">
                  {formatDollars(isWeekly ? (r.weekGainCents ?? '0') : r.netWorthCents)}
                </div>
                <div className="font-mono text-[10px] uppercase tracking-wider text-brand-textSecondary">
                  {isWeekly
                    ? `net worth ${formatDollars(r.netWorthCents, { compact: true })}`
                    : 'net worth'}
                </div>
              </div>
              {r.rank <= 10 ? (
                <ShareButton variant="icon" size="sm" anchor="right" message={traderShare(r)} />
              ) : null}
            </div>
          </li>
        ))}
      </ul>
      {state.hasMore ? (
        <div className="mt-6 text-center">
          <Button variant="outline" onClick={loadMore} disabled={state.loading}>
            {state.loading ? <OrbitLoaderMini /> : 'Load more'}
          </Button>
        </div>
      ) : null}
    </>
  );
}

function CreatorsBoard({ period }: { period: LeaderboardPeriod }) {
  const { state, loadMore } = useLeaderboard('creators', period);
  useViewerInLeaderboardPromo(state.rows);
  if (state.loading && state.rows.length === 0) {
    return <LeaderboardRowsSkeleton />;
  }
  if (state.error && state.rows.length === 0) {
    return <p className="text-brand-down">{state.error}</p>;
  }
  if (state.rows.length === 0) {
    return <p className="text-brand-textSecondary">No creators yet.</p>;
  }
  const isWeekly = period === 'weekly';
  const periodLabel = isWeekly ? 'this week' : 'all time';
  // Subtitle is just the stocks count — picking one "top stock"
  // to display per creator was misleading because the metric is
  // the SUM across all their stocks, not any single one.
  const creatorShare = (r: { rank: number; username: string }) => ({
    context: 'leaderboard' as const,
    data: {
      rank: r.rank,
      category: 'creators',
      username: r.username,
      url: `${siteOrigin()}/u/${encodeURIComponent(r.username)}`,
    },
  });
  const podium: PodiumEntry[] = state.rows.slice(0, 3).map((r) => ({
    key: r.userId,
    title: (
      <Link
        href={`/u/${encodeURIComponent(r.username)}`}
        className="inline-flex flex-wrap items-center gap-1.5"
      >
        <StyledUsername
          username={r.username}
          color={r.vipUsernameColor}
          glow={r.vipUsernameGlow}
          profileImageUrl={r.profileImageUrl}
        />
        <EquippedBadge tier={r.effectiveBadge} size="medium" />
      </Link>
    ),
    subtitle: `${r.stocksCount} stock${r.stocksCount === 1 ? '' : 's'} created`,
    primaryLabel: `Total $ traded across their stocks ${periodLabel}`,
    primary: formatDollars(r.cashInCents),
    actions: <ShareButton variant="icon" size="sm" anchor="right" message={creatorShare(r)} />,
  }));
  return (
    <>
      <TopThreePodium entries={podium} />
      <ul className="space-y-2">
        {state.rows.slice(3).map((r) => (
          <li
            key={r.userId}
            className="flex items-center justify-between gap-4 rounded-xl border border-border bg-brand-surface px-4 py-3"
          >
            <div className="flex min-w-0 items-center gap-4">
              <span className="w-8 flex-shrink-0 font-mono text-sm text-brand-textSecondary">
                {r.rank}
              </span>
              <div className="min-w-0">
                <Link
                  href={`/u/${encodeURIComponent(r.username)}`}
                  className="block truncate font-display text-base text-brand-textPrimary hover:text-brand-lime"
                >
                  <span className="inline-flex flex-wrap items-center gap-1.5">
                    <StyledUsername
                      username={r.username}
                      color={r.vipUsernameColor}
                      glow={r.vipUsernameGlow}
                      profileImageUrl={r.profileImageUrl}
                    />
                    <EquippedBadge tier={r.effectiveBadge} size="small" />
                  </span>
                </Link>
                <div className="font-mono text-[11px] text-brand-textSecondary">
                  {r.stocksCount} stock{r.stocksCount === 1 ? '' : 's'}
                </div>
              </div>
            </div>
            <div className="flex items-center gap-3">
              <div className="text-right">
                <div className="font-mono text-sm text-brand-textPrimary">
                  {formatDollars(r.cashInCents)}
                </div>
                <div className="font-mono text-[10px] uppercase tracking-wider text-brand-textSecondary">
                  $ traded {periodLabel}
                </div>
              </div>
              {r.rank <= 10 ? (
                <ShareButton variant="icon" size="sm" anchor="right" message={creatorShare(r)} />
              ) : null}
            </div>
          </li>
        ))}
      </ul>
      {state.hasMore ? (
        <div className="mt-6 text-center">
          <Button variant="outline" onClick={loadMore} disabled={state.loading}>
            {state.loading ? <OrbitLoaderMini /> : 'Load more'}
          </Button>
        </div>
      ) : null}
    </>
  );
}

function StocksBoard({ period }: { period: LeaderboardPeriod }) {
  const { state, loadMore } = useLeaderboard('stocks', period);
  if (state.loading && state.rows.length === 0) {
    return <LeaderboardRowsSkeleton />;
  }
  if (state.error && state.rows.length === 0) {
    return <p className="text-brand-down">{state.error}</p>;
  }
  if (state.rows.length === 0) {
    return <p className="text-brand-textSecondary">No stocks yet.</p>;
  }
  const isWeekly = period === 'weekly';
  const periodLabel = isWeekly ? 'this week' : 'all time';
  // Headline metric is always price per share; week-gain shows in
  // the secondary line when relevant.
  const primaryLabel = 'Price per share';
  const podium: PodiumEntry[] = state.rows.slice(0, 3).map((r) => {
    const bps = r.gainBps ?? 0;
    return {
      key: r.stockId,
      title: <Link href={`/s/${encodeURIComponent(r.ticker)}`}>{r.displayName}</Link>,
      subtitle: (
        <span>
          ${r.ticker} ·{' '}
          {r.gainBps !== null ? (
            <span className={bps >= 0 ? 'text-brand-up' : 'text-brand-down'}>
              {formatBps(bps)} {isWeekly ? 'this week' : 'since launch'}
            </span>
          ) : (
            <>
              vol {formatDollars(r.volumeCents, { compact: true })} {periodLabel}
            </>
          )}
        </span>
      ),
      primaryLabel,
      primary: formatPrice(r.currentPriceCentiCents),
      // Share action mirrored from the row-list rendering below — top
      // 3 stocks deserve a share affordance just like ranks 4-10. The
      // podium card is denser so we use the icon variant.
      actions: (
        <ShareButton
          variant="icon"
          size="sm"
          anchor="right"
          message={{
            context: 'stock',
            data: {
              ticker: r.ticker,
              name: r.displayName,
              change24hBps: r.gainBps ?? 0,
              url: `${siteOrigin()}/s/${encodeURIComponent(r.ticker)}`,
            },
          }}
        />
      ),
    };
  });
  return (
    <>
      <TopThreePodium entries={podium} />
      <ul className="space-y-2">
        {state.rows.slice(3).map((r) => (
          <li
            key={r.stockId}
            className="flex items-center justify-between gap-4 rounded-xl border border-border bg-brand-surface px-4 py-3"
          >
            <div className="flex min-w-0 items-center gap-4">
              <span className="w-8 flex-shrink-0 font-mono text-sm text-brand-textSecondary">
                {r.rank}
              </span>
              <div className="min-w-0">
                <Link
                  href={`/s/${encodeURIComponent(r.ticker)}`}
                  className="block truncate font-display text-base text-brand-textPrimary hover:text-brand-lime"
                >
                  {r.displayName}
                </Link>
                <div className="truncate font-mono text-[11px] text-brand-textSecondary">
                  ${r.ticker}
                </div>
              </div>
            </div>
            <div className="flex items-center gap-3">
              <div className="text-right">
                <div className="font-mono text-sm text-brand-lime">
                  {formatPrice(r.currentPriceCentiCents)}
                </div>
                {r.gainBps !== null ? (
                  <div
                    className={`font-mono text-[10px] uppercase tracking-wider ${
                      r.gainBps >= 0 ? 'text-brand-up' : 'text-brand-down'
                    }`}
                  >
                    {formatBps(r.gainBps)} {isWeekly ? 'this week' : 'since launch'}
                  </div>
                ) : (
                  <div className="font-mono text-[10px] uppercase tracking-wider text-brand-textSecondary">
                    vol {formatDollars(r.volumeCents, { compact: true })} this week
                  </div>
                )}
              </div>
              {r.rank <= 10 ? (
                <ShareButton
                  variant="icon"
                  size="sm"
                  anchor="right"
                  message={{
                    context: 'stock',
                    data: {
                      ticker: r.ticker,
                      name: r.displayName,
                      change24hBps: r.gainBps ?? 0,
                      url: `${siteOrigin()}/s/${encodeURIComponent(r.ticker)}`,
                    },
                  }}
                />
              ) : null}
            </div>
          </li>
        ))}
      </ul>
      {state.hasMore ? (
        <div className="mt-6 text-center">
          <Button variant="outline" onClick={loadMore} disabled={state.loading}>
            {state.loading ? <OrbitLoaderMini /> : 'Load more'}
          </Button>
        </div>
      ) : null}
    </>
  );
}

/**
 * Format basis points as "+12.34%" / "-5.67%" / "0.00%". Used by
 * the weekly stocks (top gainers) board where bps is the headline
 * sort metric. Sign is explicit so readers don't misread a small
 * negative as a small positive.
 */
function formatBps(bps: number): string {
  if (bps === 0) return '0.00%';
  const pct = Math.abs(bps) / 100;
  return `${bps > 0 ? '+' : '-'}${pct.toFixed(2)}%`;
}
