import { StockPageSkeleton } from '@/app/(app)/s/[ticker]/_skeletons/stock-page-skeleton';

/**
 * Route-segment loader for /s/[ticker]. Overrides the group-level
 * `(app)/loading.tsx` (which still renders the orbit) for this route
 * only — so the user sees the shape-matched stock skeleton while
 * Next.js compiles + streams the route, not a generic 3D spinner.
 *
 * Wrapper matches `page.tsx`'s `<div className="container py-12">`
 * exactly so there's zero horizontal layout shift when the real
 * page swaps in.
 *
 * As Phase 3 fills in skeletons for the remaining routes, each will
 * get its own `loading.tsx` here. The group-level orbit fallback
 * remains as the catch-all until every route has its own skeleton.
 */
export default function StockTickerLoading() {
  return (
    <div className="container py-12">
      <StockPageSkeleton />
    </div>
  );
}
