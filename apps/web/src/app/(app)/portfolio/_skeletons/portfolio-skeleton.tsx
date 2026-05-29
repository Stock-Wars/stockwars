import { SkeletonBox, SkeletonStack } from '@/components/skeletons/primitives';

/**
 * Page-level skeleton for /portfolio. Mirrors `portfolio-board.tsx`:
 *  - h1 username (text-4xl)
 *  - 3-col stat grid (Net worth / Quick actions / Streak)
 *  - "Your holdings" card with a header row + divide-y row list
 *  - Account card at the bottom
 *
 * Heights are measured against the real card paddings (`p-6`) and
 * row paddings (`py-3` per holding) so the swap is zero-shift.
 */
export function PortfolioSkeleton() {
  return (
    <div className="container py-12">
      {/* Username heading */}
      <div className="mb-8">
        <SkeletonBox className="h-10 w-56" />
      </div>

      {/* Top 3-card grid — net worth / quick actions / streak */}
      <div className="mb-6 grid gap-6 md:grid-cols-3">
        <NetWorthCardSkeleton />
        <QuickActionsCardSkeleton />
        <StreakCardSkeleton />
      </div>

      {/* Holdings card */}
      <div className="rounded-2xl border border-border bg-brand-surface p-6">
        <div className="mb-3 flex items-center justify-between">
          <SkeletonBox className="h-6 w-36" />
          <SkeletonBox className="h-3 w-20" />
        </div>
        <SkeletonStack count={5} gap="0" className="divide-y divide-border">
          <HoldingRowSkeleton />
        </SkeletonStack>
      </div>

      {/* Account card */}
      <div className="mt-6 rounded-2xl border border-border bg-brand-surface p-6">
        <SkeletonBox className="mb-2 h-3 w-16" />
        <SkeletonBox className="mb-4 h-4 w-48" />
        <SkeletonBox className="h-3 w-44" />
        <SkeletonBox className="mt-2 h-3 w-28" />
      </div>
    </div>
  );
}

function NetWorthCardSkeleton() {
  return (
    <div className="rounded-2xl border border-border bg-brand-surface p-6">
      <SkeletonBox className="mb-2 h-3 w-20" />
      <SkeletonBox className="mb-2 h-8 w-32" />
      <SkeletonBox className="h-3 w-44" />
    </div>
  );
}

function QuickActionsCardSkeleton() {
  return (
    <div className="flex flex-col gap-3 rounded-2xl border border-border bg-brand-surface p-6">
      <SkeletonBox className="h-3 w-24" />
      {/* Two `<Button className="w-full">` rows — default size is h-10 */}
      <SkeletonBox className="h-10 w-full" />
      <SkeletonBox className="h-10 w-full" />
    </div>
  );
}

function StreakCardSkeleton() {
  return (
    <div className="flex flex-col gap-2 rounded-2xl border border-border bg-brand-surface p-6">
      <SkeletonBox className="h-3 w-16" />
      <SkeletonBox className="h-8 w-24" />
      <SkeletonBox className="h-3 w-32" />
      <SkeletonBox className="mt-2 h-9 w-full" />
    </div>
  );
}

function HoldingRowSkeleton() {
  return (
    <div className="flex items-center justify-between py-3">
      <div className="flex flex-col gap-1">
        <SkeletonBox className="h-4 w-32" />
        <SkeletonBox className="h-3 w-44" />
      </div>
      <div className="flex flex-col items-end gap-1">
        <SkeletonBox className="h-3.5 w-20" />
        <SkeletonBox className="h-3 w-16" />
      </div>
    </div>
  );
}
