import { SkeletonBox, SkeletonCircle } from '@/components/skeletons/primitives';

/**
 * Page-level skeleton for /u/[username]. Mirrors the hero card +
 * stat row + monthly bar layout in `page.tsx`. The two secondary
 * sections (stocks-created list, recent trades) are handled by the
 * page's existing `<Suspense>` boundaries — `ProfileSectionSkeleton`
 * is exported here for those fallbacks to import.
 *
 * Hero card structure matched 1:1 to the real layout:
 *  - top row: avatar + name + share/report (p-8, items-start gap-6)
 *  - net worth band: bg-brand-midnight/40 px-8 py-6, text-5xl value
 *  - 3-col stat strip: divide-x, each column has label + value
 *  - monthly bar band: px-8 py-5
 */
export function ProfilePageSkeleton() {
  return (
    <main className="container max-w-3xl py-10">
      <section className="overflow-hidden rounded-2xl border border-border bg-brand-surface">
        {/* Hero top */}
        <div className="flex items-start gap-6 p-8">
          <SkeletonCircle size={72} />
          <div className="min-w-0 flex-1">
            <SkeletonBox className="mb-3 h-9 w-48" />
            <SkeletonBox className="h-3 w-32" />
          </div>
          <div className="flex items-center gap-2">
            <SkeletonBox className="h-7 w-7 rounded-full" />
            <SkeletonBox className="h-7 w-7 rounded-full" />
          </div>
        </div>
        {/* Net worth band */}
        <div className="border-t border-border bg-brand-midnight/40 px-8 py-6">
          <SkeletonBox className="mb-2 h-3 w-20" />
          <SkeletonBox className="h-12 w-64" />
        </div>
        {/* 3-col stat strip */}
        <div className="grid grid-cols-3 divide-x divide-border border-t border-border">
          <StatColumnSkeleton />
          <StatColumnSkeleton />
          <StatColumnSkeleton />
        </div>
        {/* Monthly stock usage bar */}
        <div className="border-t border-border px-8 py-5">
          <div className="mb-2 flex items-center justify-between">
            <SkeletonBox className="h-3 w-32" />
            <SkeletonBox className="h-3.5 w-16" />
          </div>
          <SkeletonBox className="h-1.5 w-full rounded-full" />
        </div>
      </section>

      {/* Badge gallery slot */}
      <div className="mt-8">
        <SkeletonBox className="mb-3 h-5 w-32" />
        <div className="flex flex-wrap gap-3">
          <SkeletonCircle size={56} />
          <SkeletonCircle size={56} />
          <SkeletonCircle size={56} />
          <SkeletonCircle size={56} />
        </div>
      </div>

      {/* Stocks-created section */}
      <ProfileSectionSkeleton />
      {/* Recent activity section */}
      <ProfileSectionSkeleton />
    </main>
  );
}

function StatColumnSkeleton() {
  return (
    <div className="px-4 py-4">
      <SkeletonBox className="mb-2 h-3 w-20" />
      <SkeletonBox className="h-5 w-16" />
    </div>
  );
}

/**
 * Secondary section fallback. Used by the page's existing
 * `<Suspense>` boundaries around `<StocksSection>` and
 * `<TradesSection>` so each streams in independently after the hero
 * has painted.
 *
 * Section shape matches the real "Stocks by @user" layout:
 * heading + 2-col grid of `rounded-xl border p-4` mini cards.
 */
export function ProfileSectionSkeleton() {
  return (
    <section className="mt-8">
      <div className="mb-4 flex items-center justify-between">
        <SkeletonBox className="h-6 w-48" />
        <SkeletonBox className="h-3 w-16" />
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="rounded-xl border border-border bg-brand-surface p-4">
            <div className="mb-2 flex items-center justify-between gap-2">
              <div className="min-w-0 flex-1">
                <SkeletonBox className="mb-1 h-4 w-32" />
                <SkeletonBox className="h-3 w-24" />
              </div>
              <SkeletonBox className="h-5 w-14 rounded-full" />
            </div>
            <SkeletonBox className="mb-1 h-5 w-20" />
            <SkeletonBox className="h-3 w-28" />
          </div>
        ))}
      </div>
    </section>
  );
}
