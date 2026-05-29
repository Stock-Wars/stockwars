import { MarketsSkeleton } from '@/app/(app)/markets/_skeletons/markets-skeleton';

/**
 * Route-segment loader for /markets. Overrides the group-level
 * `(app)/loading.tsx` orbit for this route only. Wrapper matches the
 * shell's outer container so there's zero layout shift on swap.
 */
export default function MarketsLoading() {
  return (
    <main className="container py-8">
      <MarketsSkeleton />
    </main>
  );
}
