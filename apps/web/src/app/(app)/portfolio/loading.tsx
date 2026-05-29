import { PortfolioSkeleton } from '@/app/(app)/portfolio/_skeletons/portfolio-skeleton';

/**
 * Route-segment loader for /portfolio. Overrides the group-level
 * `(app)/loading.tsx` orbit. PortfolioSkeleton owns its own
 * `<div className="container py-12">` wrapper since that's the
 * shape `portfolio-board.tsx` renders at the ready state.
 */
export default function PortfolioLoading() {
  return <PortfolioSkeleton />;
}
