import { LeaderboardsSkeleton } from '@/app/(app)/leaderboards/_skeletons/leaderboards-skeleton';

/**
 * Route-segment loader for /leaderboards. Overrides the group-level
 * `(app)/loading.tsx` orbit. The skeleton owns its `<main>` wrapper
 * since the real page renders one too.
 */
export default function LeaderboardsLoading() {
  return <LeaderboardsSkeleton />;
}
