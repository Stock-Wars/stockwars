'use client';

import { MarketsGridSkeleton } from '@/app/(app)/markets/_skeletons/markets-skeleton';
import { EquippedBadge } from '@/components/badges/EquippedBadge';
import { StyledUsername } from '@/components/cosmetics/StyledUsername';
import { VerifiedCheckmark } from '@/components/cosmetics/VerifiedCheckmark';
import { FilterChips } from '@/components/discovery/filter-chips';
import { OrbitLoaderMini } from '@/components/orbit-loader';
import { ReportButton } from '@/components/reports/ReportButton';
import { ShareButton } from '@/components/sharing/ShareButton';
import { StockImage, stockNameColor } from '@/components/stocks/StockImage';
import { LikeButton } from '@/components/stocks/like-button';
import { stockNameFontClass } from '@/components/stocks/stock-name-font';
import { Button } from '@/components/ui/button';
import { useDiscoveryFeed } from '@/hooks/use-discovery-feed';
import { siteOrigin } from '@/lib/site-origin';
import { cn } from '@/lib/utils';
import { useAuth } from '@clerk/nextjs';
import { type DiscoveryFilter, formatDollars, formatPrice } from '@stockwars/api-client';
import { ArrowDownRight, ArrowUpRight, Eye, Flame, Search, Users } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { usePostHog } from 'posthog-js/react';
import { useCallback, useEffect, useState } from 'react';

/**
 * Markets list. The Phase 4 follow-up folded the standalone
 * /discover page into here so users have one place to browse
 * stocks instead of two near-identical pages. The four discovery
 * filter chips replace the old sort buttons (which were a strict
 * subset of what these expose). Search overrides the chips when
 * the user is typing.
 */
// Whitelist of valid filter values to validate localStorage payloads
// (LS is user-writable; never trust it without a guard).
const VALID_FILTERS: ReadonlySet<DiscoveryFilter> = new Set([
  'trending',
  'top_gainers_24h',
  'top_losers_24h',
  'most_expensive',
  'newly_listed',
  'listed',
]);
const FILTER_STORAGE_KEY = 'stockwars.markets.filter';

export function StockListShell() {
  const { isLoaded, isSignedIn } = useAuth();
  const router = useRouter();
  const posthog = usePostHog();
  // Persist the filter chip selection so navigating into a stock
  // and back returns the user to the same view. localStorage is
  // the right surface here: we don't want it in the URL (markets
  // is the same page regardless), and we don't want it to reset
  // on refresh either. Reading happens in an effect (not initial
  // useState) because localStorage isn't available during SSR.
  const [filter, setFilter] = useState<DiscoveryFilter>('trending');
  useEffect(() => {
    try {
      const stored = window.localStorage.getItem(FILTER_STORAGE_KEY);
      if (stored && VALID_FILTERS.has(stored as DiscoveryFilter)) {
        setFilter(stored as DiscoveryFilter);
      }
    } catch {
      // localStorage can throw in private-mode Safari etc.; the
      // default trending filter is fine in that case.
    }
  }, []);
  const setFilterPersistent = useCallback((next: DiscoveryFilter) => {
    setFilter(next);
    try {
      window.localStorage.setItem(FILTER_STORAGE_KEY, next);
    } catch {
      // Same private-mode caveat — drop on the floor.
    }
  }, []);
  const [searchInput, setSearchInput] = useState('');
  // Debounce the search query so each keystroke doesn't fire a
  // discoveryFeed request — 250ms is the usual sweet spot between
  // "feels live" and "doesn't spam the API on every char".
  const [debouncedQ, setDebouncedQ] = useState('');
  useEffect(() => {
    const handle = setTimeout(() => setDebouncedQ(searchInput), 250);
    return () => clearTimeout(handle);
  }, [searchInput]);

  const { state, loadMore, patchItem } = useDiscoveryFeed(filter, debouncedQ);

  useEffect(() => {
    if (!isLoaded) return;
    if (!isSignedIn) router.replace('/');
  }, [isLoaded, isSignedIn, router]);

  const isSearching = debouncedQ.trim().length > 0;

  return (
    <div>
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <div className="relative flex-1 min-w-[220px]">
          <Search
            size={14}
            strokeWidth={2.25}
            className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-brand-textSecondary"
          />
          <input
            type="search"
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            placeholder="Search stocks by ticker or name…"
            className="h-9 w-full rounded-full border border-border bg-brand-surfaceElev pl-8 pr-3 font-mono text-xs text-brand-textPrimary placeholder:text-brand-textSecondary focus:border-brand-lime focus:outline-none"
          />
        </div>
        <Link href="/create">
          <Button size="sm" className="font-display">
            Create stock
          </Button>
        </Link>
      </div>
      {/* Filter chips are disabled-looking while searching since the
          search overrides them. Click a chip to clear the search. */}
      <div className={isSearching ? 'pointer-events-none opacity-40' : ''}>
        <FilterChips
          active={filter}
          onChange={(next) => {
            setFilterPersistent(next);
            setSearchInput('');
          }}
        />
      </div>

      {state.loading && state.items.length === 0 ? (
        <MarketsGridSkeleton />
      ) : state.error && state.items.length === 0 ? (
        <p className="text-brand-down">{state.error}</p>
      ) : state.items.length === 0 ? (
        isSearching ? (
          <div className="rounded-2xl border border-border bg-brand-surface p-8 text-center">
            <p className="text-brand-textSecondary">
              No stocks match{' '}
              <span className="font-mono text-brand-textPrimary">“{debouncedQ}”</span>.
            </p>
          </div>
        ) : (
          <div className="rounded-2xl border border-border bg-brand-surface p-8 text-center">
            <p className="mb-4 text-brand-textSecondary">No stocks yet — be the first.</p>
            <Link href="/create">
              <Button size="lg" className="font-display">
                Create the first stock
              </Button>
            </Link>
          </div>
        )
      ) : (
        <>
          {/* Single column until `lg` (1024px) so the card always
              has room for the full display name + `$TICKER · @creator`
              line without wrapping awkwardly. `lg:grid-cols-2`
              (~410px per card) and `xl:grid-cols-3` (~430px per card,
              accounting for the 192px sidebar + page padding) keep
              clearance at every breakpoint above that. */}
          {/* `auto-rows-fr` makes every grid row the same track height
              (= the tallest card's height), and the inner `h-full`
              chain lets each card stretch into that track. Result:
              every card in a row reads as the same size, no matter
              how long the display name or whether the trending pill
              is shown. */}
          {/* Spotlight target for the onboarding tour's `pick` step
              sits on the WHOLE grid so the highlight encompasses
              every available stock — the user can pick any one
              they want, not just the first card. */}
          <div data-tour="pick" className="grid auto-rows-fr gap-4 lg:grid-cols-2 xl:grid-cols-3">
            {state.items.map((item, index) => (
              <div key={item.stockId} className="relative h-full">
                <Link
                  href={`/s/${item.ticker}`}
                  className="block h-full"
                  onClick={() =>
                    posthog?.capture('stock_card_clicked', {
                      stock_id: item.stockId,
                      ticker: item.ticker,
                      position: index,
                      filter,
                    })
                  }
                >
                  <div
                    className="group relative flex h-full min-h-[18rem] flex-col overflow-hidden rounded-2xl border border-border bg-brand-surface p-5 transition-all duration-200 hover:-translate-y-0.5 hover:border-brand-lime/60 hover:shadow-[0_8px_24px_-12px_rgba(196,255,0,0.35)]"
                    // VIP color (or trending tint) bleed across the
                    // top edge of the card — adds a touch of stock-
                    // specific personality without competing with the
                    // content. Defaults to a subtle lime sheen on
                    // trending stocks so the trending hint reads at
                    // a glance even before the user's eye lands on
                    // the pill.
                    style={
                      item.customColorPrimary
                        ? {
                            backgroundImage: `linear-gradient(180deg, ${item.customColorPrimary}12 0%, transparent 35%)`,
                          }
                        : item.isTrending
                          ? {
                              backgroundImage:
                                'linear-gradient(180deg, rgba(196,255,0,0.06) 0%, transparent 35%)',
                            }
                          : undefined
                    }
                  >
                    {/* Layout invariant (revised): the top cluster
                        (image | title | ticker) flows naturally so 1-
                        and 2-line names both sit flush against the
                        image top with no reserved gap. Status pills
                        render INLINE on the ticker row so their
                        presence never shifts other content. The
                        bottom block (price + stats + footer) is
                        anchored with `mt-auto`, and the grid's
                        `auto-rows-fr` keeps neighboring cards equal-
                        height regardless. Share + report cluster
                        is absolutely positioned, out of the flow. */}
                    <div className="flex items-start gap-3 pr-20">
                      <StockImage
                        ticker={item.ticker}
                        customImageUrl={item.customImageUrl}
                        customColorPrimary={item.customColorPrimary}
                        customColorAccent={item.customColorAccent}
                        size={64}
                      />
                      <div className="min-w-0 flex-1">
                        <div
                          className={cn(
                            'line-clamp-3 break-words text-2xl font-bold leading-tight',
                            stockNameFontClass(item.customGlyphId),
                          )}
                          style={{
                            color:
                              stockNameColor({
                                customImageUrl: item.customImageUrl,
                                customColorPrimary: item.customColorPrimary,
                                customColorAccent: item.customColorAccent,
                              }) ?? undefined,
                          }}
                        >
                          {item.displayName}
                        </div>
                        <div className="mt-1 flex h-7 min-w-0 items-center gap-1 overflow-hidden whitespace-nowrap font-mono text-xs text-brand-textSecondary">
                          <span className="shrink-0">${item.ticker}</span>
                          {item.isVerified ? <VerifiedCheckmark size={18} /> : null}
                          <span className="shrink-0">·</span>
                          {/* Username + equipped-badge cluster is its
                              own clickable region that routes to the
                              creator's profile. Lives inside the card-
                              wide <Link>, so we use a span + onClick
                              + stopPropagation instead of a nested
                              <Link> / <button> (nested interactive
                              elements inside an anchor are invalid
                              HTML). The role="link" is the right
                              semantic for AT here. */}
                          {/* biome-ignore lint/a11y/useSemanticElements: parent is already <a>, can't nest interactive elements */}
                          <span
                            role="link"
                            tabIndex={0}
                            aria-label={`View @${item.creatorUsername}'s profile`}
                            className="inline-flex min-w-0 cursor-pointer items-center gap-1 truncate rounded-sm hover:text-brand-lime focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-lime"
                            onClick={(e) => {
                              e.preventDefault();
                              e.stopPropagation();
                              router.push(`/u/${encodeURIComponent(item.creatorUsername)}`);
                            }}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter' || e.key === ' ') {
                                e.preventDefault();
                                e.stopPropagation();
                                router.push(`/u/${encodeURIComponent(item.creatorUsername)}`);
                              }
                            }}
                          >
                            <StyledUsername
                              username={item.creatorUsername}
                              color={item.creatorVipUsernameColor}
                              glow={item.creatorVipUsernameGlow}
                              profileImageUrl={item.creatorProfileImageUrl}
                              mono
                            />
                            <EquippedBadge tier={item.creatorEffectiveBadge} size="small" />
                          </span>
                        </div>
                        {/* Trending / Listed pills used to sit inline
                            on the ticker row with `ml-auto`, but when
                            a card was narrow the pill ate the entire
                            row and the username got truncated to
                            nothing. Moving them to their own line
                            below the ticker row guarantees both
                            signals — "who made this" and "is it
                            trending" — are always visible. */}
                        {item.isTrending || item.listedAt ? (
                          <div className="mt-1.5 flex items-center gap-1">
                            {item.isTrending ? (
                              <span className="inline-flex items-center gap-1 rounded-full border border-brand-lime/40 bg-brand-lime/10 px-2 py-0.5 font-mono text-[9px] uppercase tracking-wider text-brand-lime">
                                <Flame size={9} strokeWidth={2.5} />
                                Trending
                              </span>
                            ) : null}
                            {item.listedAt ? (
                              <span className="inline-flex items-center gap-1 rounded-full border border-brand-gold/40 bg-brand-gold/10 px-2 py-0.5 font-mono text-[9px] uppercase tracking-wider text-brand-gold">
                                <span className="h-1.5 w-1.5 rounded-full bg-brand-gold" />
                                Listed
                              </span>
                            ) : null}
                          </div>
                        ) : null}
                      </div>
                    </div>
                    {/* `mt-auto` on this wrapper anchors the whole
                        bottom block (price + stats + footer) to the
                        bottom of the card. The top cluster above is
                        allowed to grow into the leftover space — a
                        2- or 3-line title eats into the empty area
                        between itself and this block instead of
                        pushing the price/stats/footer downward.
                        Result: across every card in a row, the price
                        row is at the same y-offset regardless of how
                        tall the title is. */}
                    <div className="mt-auto">
                      <div className="mb-4 flex items-end justify-between gap-3">
                        <div className="min-w-0">
                          <div className="font-mono text-[10px] uppercase tracking-wider text-brand-textSecondary">
                            Price
                          </div>
                          <div className="font-mono text-2xl font-semibold tracking-tight text-brand-lime">
                            {formatPrice(item.currentPriceCentiCents)}
                          </div>
                        </div>
                        <ChangeBadge bps={item.change24hBps} />
                      </div>
                      <div className="grid grid-cols-2 gap-3 text-xs">
                        <div className="rounded-lg border border-border/60 bg-brand-midnight/40 px-2.5 py-2">
                          <div className="font-mono text-[10px] uppercase tracking-wider text-brand-textSecondary">
                            24h volume
                          </div>
                          <div className="mt-0.5 font-mono text-sm text-brand-textPrimary">
                            {formatDollars(item.volume24hCents, { compact: true })}
                          </div>
                        </div>
                        <div className="rounded-lg border border-border/60 bg-brand-midnight/40 px-2.5 py-2">
                          <div className="font-mono text-[10px] uppercase tracking-wider text-brand-textSecondary">
                            Holders
                          </div>
                          <div className="mt-0.5 inline-flex items-center gap-1 font-mono text-sm text-brand-textPrimary">
                            <Users
                              size={12}
                              strokeWidth={2.25}
                              className="text-brand-textSecondary"
                            />
                            {item.holders}
                          </div>
                        </div>
                      </div>
                      <div className="mt-3 flex items-center justify-between border-t border-border/40 pt-3">
                        <LikeButton
                          stockId={item.stockId}
                          liked={item.viewerLiked}
                          count={item.likeCount}
                          onUpdated={({ liked, count }) =>
                            patchItem(item.stockId, { viewerLiked: liked, likeCount: count })
                          }
                        />
                        <div className="inline-flex items-center gap-1 font-mono text-[11px] text-brand-textSecondary">
                          <Eye size={12} strokeWidth={2.25} />
                          {item.viewerCount}
                        </div>
                      </div>
                    </div>
                  </div>
                </Link>
                {/* Phase 5: small share icon in the corner. Sits OUTSIDE
                    the Link so its clicks don't navigate the card —
                    z-index keeps it tap-targetable above the link.
                    Phase 6 follow-up: Report icon next to it; uses
                    `inline` would be too small, so we use the chip
                    variant at sm with no label. */}
                <div className="absolute right-3 top-3 z-10 flex items-center gap-1.5">
                  <ShareButton
                    variant="icon"
                    size="sm"
                    anchor="right"
                    message={{
                      context: 'stock',
                      data: {
                        ticker: item.ticker,
                        name: item.displayName,
                        change24hBps: item.change24hBps,
                        url: `${siteOrigin()}/s/${encodeURIComponent(item.ticker)}`,
                      },
                    }}
                  />
                  <ReportButton
                    variant="icon"
                    size="sm"
                    targetType="STOCK"
                    targetId={item.stockId}
                    targetLabel={`$${item.ticker} — ${item.displayName}`}
                  />
                </div>
              </div>
            ))}
          </div>
          {state.cursor ? (
            <div className="mt-6 text-center">
              <Button variant="outline" onClick={loadMore} disabled={state.loading}>
                {state.loading ? <OrbitLoaderMini /> : 'Load more'}
              </Button>
            </div>
          ) : null}
        </>
      )}
    </div>
  );
}

function ChangeBadge({ bps }: { bps: number }) {
  if (bps === 0) {
    return (
      <div className="inline-flex shrink-0 items-center rounded-full border border-border bg-brand-midnight/40 px-2 py-1 font-mono text-[10px] uppercase tracking-wider text-brand-textSecondary">
        Flat 24h
      </div>
    );
  }
  const positive = bps > 0;
  const pct = Math.abs(bps) / 100;
  return (
    <div
      className={`inline-flex shrink-0 items-center gap-1 rounded-full border px-2 py-1 font-mono text-xs font-semibold ${
        positive
          ? 'border-brand-up/30 bg-brand-up/10 text-brand-up'
          : 'border-brand-down/30 bg-brand-down/10 text-brand-down'
      }`}
    >
      {positive ? (
        <ArrowUpRight size={12} strokeWidth={2.5} />
      ) : (
        <ArrowDownRight size={12} strokeWidth={2.5} />
      )}
      {positive ? '+' : '-'}
      {pct.toFixed(2)}%
    </div>
  );
}
