import { SkeletonBox, SkeletonCircle, SkeletonStack } from '@/components/skeletons/primitives';

/**
 * Page-level skeleton for /markets. Mirrors `stock-list-shell.tsx`:
 *  - search row (`h-9 rounded-full` input) + create-stock button
 *  - filter chips strip
 *  - `grid auto-rows-fr gap-4 lg:grid-cols-2 xl:grid-cols-3` of
 *    `min-h-[18rem]` stock cards
 *
 * Card internal rhythm matches the real card top-to-bottom: identity
 * row (image + name + ticker chips), price block, 2-col stats, and
 * the bottom action strip separated by a border.
 */
export function MarketsSkeleton() {
  return (
    <div>
      <div className="mb-4 flex flex-wrap items-center gap-3">
        {/* Search input — h-9 rounded-full */}
        <SkeletonBox className="h-9 flex-1 min-w-[220px] rounded-full" />
        {/* Create stock button — sm size ≈ h-9 */}
        <SkeletonBox className="h-9 w-28" />
      </div>
      {/* Filter chips row */}
      <div className="mb-6 flex flex-wrap gap-2">
        <SkeletonBox className="h-7 w-20 rounded-full" />
        <SkeletonBox className="h-7 w-28 rounded-full" />
        <SkeletonBox className="h-7 w-24 rounded-full" />
        <SkeletonBox className="h-7 w-32 rounded-full" />
        <SkeletonBox className="h-7 w-24 rounded-full" />
      </div>
      <MarketsGridSkeleton />
    </div>
  );
}

/**
 * Just the stock-card grid. Reused by `stock-list-shell.tsx`'s
 * in-shell loading branch — by then the search + filter chips above
 * are already rendered, so we only need to swap the grid region.
 */
export function MarketsGridSkeleton() {
  return (
    <div className="grid auto-rows-fr gap-4 lg:grid-cols-2 xl:grid-cols-3">
      {Array.from({ length: 6 }, (_, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: static placeholder grid
        <MarketCardSkeleton key={i} />
      ))}
    </div>
  );
}

function MarketCardSkeleton() {
  return (
    <div className="flex h-full min-h-[18rem] flex-col rounded-2xl border border-border bg-brand-surface p-5">
      {/* Identity row */}
      <div className="flex items-start gap-3 pr-20">
        <SkeletonBox className="h-12 w-12 shrink-0 rounded-xl" />
        <div className="min-w-0 flex-1">
          <SkeletonBox className="mb-2 h-5 w-40" />
          <SkeletonBox className="h-3 w-32" />
        </div>
      </div>
      {/* Price block */}
      <div className="mt-5 mb-3 flex items-end justify-between">
        <div>
          <SkeletonBox className="mb-1 h-3 w-12" />
          <SkeletonBox className="h-6 w-24" />
        </div>
        <SkeletonBox className="h-5 w-14 rounded-full" />
      </div>
      {/* 2-col stats */}
      <div className="grid grid-cols-2 gap-3">
        <div>
          <SkeletonBox className="mb-1 h-3 w-16" />
          <SkeletonBox className="h-3.5 w-20" />
        </div>
        <div>
          <SkeletonBox className="mb-1 h-3 w-16" />
          <SkeletonBox className="h-3.5 w-12" />
        </div>
      </div>
      {/* Bottom action strip */}
      <div className="mt-auto flex items-center justify-between border-t border-border/40 pt-3">
        <SkeletonBox className="h-3 w-20" />
        <div className="flex items-center gap-2">
          <SkeletonCircle size={20} />
          <SkeletonBox className="h-3 w-8" />
        </div>
      </div>
    </div>
  );
}
