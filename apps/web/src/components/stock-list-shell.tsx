'use client';

import { FilterChips } from '@/components/discovery/filter-chips';
import { ShareButton } from '@/components/sharing/ShareButton';
import { LikeButton } from '@/components/stocks/like-button';
import { Button } from '@/components/ui/button';
import { useDiscoveryFeed } from '@/hooks/use-discovery-feed';
import { siteOrigin } from '@/lib/site-origin';
import { useAuth } from '@clerk/nextjs';
import { type DiscoveryFilter, formatDollars, formatPrice } from '@stockwars/api-client';
import { Eye, Flame, Search } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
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
        <Link href="/stocks/create">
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
        <p className="text-brand-textSecondary">
          {isSearching ? `Searching for “${debouncedQ}”…` : 'Loading stocks…'}
        </p>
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
            <Link href="/stocks/create">
              <Button size="lg" className="font-display">
                Create the first stock
              </Button>
            </Link>
          </div>
        )
      ) : (
        <>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {state.items.map((item) => (
              <div key={item.stockId} className="relative">
                <Link href={`/s/${item.ticker}`} className="block">
                  <div className="rounded-2xl border border-border bg-brand-surface p-5 transition-colors hover:border-brand-lime/50">
                    <div className="mb-3 flex items-start justify-between gap-2">
                      <div>
                        <div className="flex items-center gap-2">
                          <div className="font-display text-2xl font-bold text-brand-textPrimary">
                            {item.displayName}
                          </div>
                          {item.isTrending ? (
                            <span className="inline-flex items-center gap-1 rounded-full border border-brand-lime/30 bg-brand-lime/10 px-2 py-0.5 font-mono text-[9px] uppercase tracking-wider text-brand-lime">
                              <Flame size={10} strokeWidth={2.25} />
                              Trending
                            </span>
                          ) : null}
                        </div>
                        <div className="font-mono text-xs text-brand-textSecondary">
                          ${item.ticker} · @{item.creatorUsername}
                        </div>
                      </div>
                      {item.listedAt ? (
                        <span className="rounded-full bg-brand-gold/20 px-2 py-1 font-mono text-[10px] uppercase tracking-wider text-brand-gold">
                          Listed
                        </span>
                      ) : null}
                    </div>
                    <div className="mb-3 flex items-end justify-between">
                      <div>
                        <div className="font-mono text-xs uppercase tracking-wider text-brand-textSecondary">
                          Price
                        </div>
                        <div className="font-mono text-xl text-brand-lime">
                          {formatPrice(item.currentPriceCentiCents)}
                        </div>
                      </div>
                      <ChangeBadge bps={item.change24hBps} />
                    </div>
                    <div className="grid grid-cols-2 gap-3 text-xs">
                      <div>
                        <div className="font-mono uppercase tracking-wider text-brand-textSecondary">
                          24h volume
                        </div>
                        <div className="font-mono text-brand-textPrimary">
                          {formatDollars(item.volume24hCents, { compact: true })}
                        </div>
                      </div>
                      <div>
                        <div className="font-mono uppercase tracking-wider text-brand-textSecondary">
                          Holders
                        </div>
                        <div className="font-mono text-brand-textPrimary">{item.holders}</div>
                      </div>
                    </div>
                    {/* Heart + viewer count row. Heart preventDefault's
                      so clicking it doesn't navigate the parent Link;
                      the eye icon is a passive read-only count. */}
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
                </Link>
                {/* Phase 5: small share icon in the corner. Sits OUTSIDE
                    the Link so its clicks don't navigate the card —
                    z-index keeps it tap-targetable above the link. */}
                <div className="absolute right-3 top-3 z-10">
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
                </div>
              </div>
            ))}
          </div>
          {state.cursor ? (
            <div className="mt-6 text-center">
              <Button variant="outline" onClick={loadMore} disabled={state.loading}>
                {state.loading ? 'Loading…' : 'Load more'}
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
      <div className="font-mono text-[10px] uppercase tracking-wider text-brand-textSecondary">
        flat 24h
      </div>
    );
  }
  const positive = bps > 0;
  const pct = Math.abs(bps) / 100;
  return (
    <div className={`font-mono text-xs ${positive ? 'text-brand-up' : 'text-brand-down'}`}>
      {positive ? '+' : '-'}
      {pct.toFixed(2)}% 24h
    </div>
  );
}
