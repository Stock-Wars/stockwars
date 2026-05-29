import { SkeletonBox, SkeletonCircle, SkeletonStack } from '@/components/skeletons/primitives';

/**
 * Page-level skeleton for /leaderboards. Mirrors `leaderboard-tabs.tsx`:
 *  - title row (h1 + share button)
 *  - tab strip + period toggle row
 *  - a list of `rounded-xl border bg-brand-surface px-4 py-3` rows
 *    each with rank + avatar + name + value
 */
export function LeaderboardsSkeleton() {
  return (
    <main className="container py-8">
      {/* Title row */}
      <div className="mb-6 flex items-center justify-between gap-4">
        <SkeletonBox className="h-10 w-56" />
        <SkeletonBox className="h-7 w-7 rounded-full" />
      </div>
      {/* Tab strip + period toggle */}
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <SkeletonBox className="h-9 w-72 rounded-md" />
        <SkeletonBox className="h-9 w-40 rounded-md" />
      </div>
      <LeaderboardRowsSkeleton />
    </main>
  );
}

/**
 * Just the list of ranked rows. Reused by `leaderboard-tabs.tsx`'s
 * per-tab loading states — by then the title + tab strip are
 * already rendered, so the in-tab swap is for the rows region only.
 */
export function LeaderboardRowsSkeleton() {
  return (
    <SkeletonStack count={10} gap="0.5rem">
      <LeaderboardRowSkeleton />
    </SkeletonStack>
  );
}

function LeaderboardRowSkeleton() {
  return (
    <div className="flex items-center justify-between rounded-xl border border-border bg-brand-surface px-4 py-3">
      <div className="flex items-center gap-4">
        {/* Rank number */}
        <SkeletonBox className="h-4 w-6" />
        {/* Avatar tile (h-10 w-10) — square per real layout */}
        <SkeletonBox className="h-10 w-10 rounded-lg" />
        <SkeletonBox className="h-4 w-32" />
      </div>
      <div className="flex flex-col items-end gap-1">
        <SkeletonBox className="h-3.5 w-20" />
        <SkeletonBox className="h-3 w-16" />
      </div>
    </div>
  );
}
