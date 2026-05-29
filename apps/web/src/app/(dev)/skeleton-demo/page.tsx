import { LeaderboardsSkeleton } from '@/app/(app)/leaderboards/_skeletons/leaderboards-skeleton';
import { MarketsSkeleton } from '@/app/(app)/markets/_skeletons/markets-skeleton';
import { PortfolioSkeleton } from '@/app/(app)/portfolio/_skeletons/portfolio-skeleton';
import { StockPageSkeleton } from '@/app/(app)/s/[ticker]/_skeletons/stock-page-skeleton';
import { ProfilePageSkeleton } from '@/app/(app)/u/[username]/_skeletons/profile-skeleton';
import {
  SkeletonBox,
  SkeletonCircle,
  SkeletonStack,
  SkeletonText,
} from '@/components/skeletons/primitives';
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';

/**
 * Dev-only showroom for the skeleton primitives. Lets future
 * route-level skeletons crib from a consistent reference and
 * confirms the primitives compose into the shapes we'll actually
 * need (avatar + text rows, stat cards, table rows, chart, etc.).
 *
 * Gated to non-production builds via `notFound()` so a stray
 * deploy can't leak this surface. The route group `(dev)` doesn't
 * affect the URL — this lives at `/skeleton-demo`.
 */

export const metadata: Metadata = {
  robots: { index: false, follow: false },
};

export default function SkeletonDemoPage() {
  if (process.env.NODE_ENV === 'production') notFound();

  return (
    <main className="container max-w-5xl py-12 space-y-12">
      <header>
        <h1 className="font-display text-4xl font-bold text-brand-textPrimary">
          Skeleton primitives
        </h1>
        <p className="mt-2 text-brand-textSecondary">
          Reference for the four primitives in{' '}
          <code className="font-mono text-xs">components/skeletons/primitives.tsx</code> and example
          compositions. Dev-only — see{' '}
          <code className="font-mono text-xs">docs/loading-policy.md</code>.
        </p>
      </header>

      <Section title="SkeletonBox" hint="Rounded rectangle. The workhorse.">
        <div className="space-y-3">
          <SkeletonBox className="h-4 w-32" />
          <SkeletonBox className="h-8 w-64" />
          <SkeletonBox className="h-24 w-full" />
          <SkeletonBox className="h-10 w-10 rounded-full" />
        </div>
      </Section>

      <Section title="SkeletonText" hint="Stacked text bars; last line tapers by default.">
        <div className="grid gap-6 md:grid-cols-3">
          <div>
            <p className="mb-2 font-mono text-[10px] uppercase tracking-wider text-brand-textSecondary">
              lines={1}
            </p>
            <SkeletonText lines={1} />
          </div>
          <div>
            <p className="mb-2 font-mono text-[10px] uppercase tracking-wider text-brand-textSecondary">
              lines={3}
            </p>
            <SkeletonText lines={3} />
          </div>
          <div>
            <p className="mb-2 font-mono text-[10px] uppercase tracking-wider text-brand-textSecondary">
              lines={3} widths=["80%", "100%", "40%"]
            </p>
            <SkeletonText lines={3} widths={['80%', '100%', '40%']} />
          </div>
        </div>
      </Section>

      <Section title="SkeletonCircle" hint="Avatar/icon placeholders. Numeric size in CSS pixels.">
        <div className="flex items-end gap-4">
          <SkeletonCircle size={20} />
          <SkeletonCircle size={32} />
          <SkeletonCircle size={48} />
          <SkeletonCircle size={64} />
          <SkeletonCircle size={80} />
        </div>
      </Section>

      <Section title="SkeletonStack" hint="Repeat a row template N times with a uniform gap.">
        <SkeletonStack count={4} gap="0.75rem">
          <SkeletonBox className="h-10 w-full" />
        </SkeletonStack>
      </Section>

      <header className="border-t border-border pt-8">
        <h2 className="font-display text-2xl font-bold text-brand-textPrimary">Compositions</h2>
        <p className="mt-2 text-brand-textSecondary">
          What the primitives look like when composed into shapes we'll need in Phase 3.
        </p>
      </header>

      <Section title="Avatar + name row" hint="Used in: leaderboards, top holders, comments.">
        <SkeletonStack count={3} gap="0.75rem">
          <div className="flex items-center gap-3 rounded-xl border border-border bg-brand-surface px-4 py-3">
            <SkeletonCircle size={36} />
            <div className="flex-1">
              <SkeletonBox className="mb-2 h-3.5 w-32" />
              <SkeletonBox className="h-3 w-20" />
            </div>
            <SkeletonBox className="h-4 w-16" />
          </div>
        </SkeletonStack>
      </Section>

      <Section title="Stock card" hint="Used in: /markets grid.">
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {[0, 1, 2].map((i) => (
            <div key={i} className="rounded-2xl border border-border bg-brand-surface p-5">
              <div className="mb-3 flex items-start justify-between gap-2">
                <div className="flex-1">
                  <SkeletonBox className="mb-2 h-6 w-40" />
                  <SkeletonBox className="h-3 w-28" />
                </div>
                <SkeletonBox className="h-5 w-12 rounded-full" />
              </div>
              <div className="mb-3 flex items-end justify-between">
                <SkeletonBox className="h-7 w-24" />
                <SkeletonBox className="h-5 w-14" />
              </div>
              <SkeletonBox className="h-2 w-full rounded-full" />
            </div>
          ))}
        </div>
      </Section>

      <Section title="Chart" hint="Used in: /s/[ticker].">
        <div className="rounded-2xl border border-border bg-brand-surface p-3">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <SkeletonBox className="h-7 w-28 rounded-md" />
            <SkeletonBox className="h-7 w-56 rounded-md" />
          </div>
          <SkeletonBox className="h-[min(70vh,600px)] w-full md:h-[min(75vh,720px)]" />
        </div>
      </Section>

      <Section title="Trade panel" hint="Used in: /s/[ticker] right column.">
        <div className="space-y-4 rounded-2xl border border-border bg-brand-surface p-5">
          <SkeletonBox className="h-9 w-full rounded-md" />
          <SkeletonBox className="h-12 w-full rounded-md" />
          <div className="space-y-2">
            <SkeletonText lines={2} widths={['40%', '60%']} />
          </div>
          <div className="grid grid-cols-2 gap-2">
            <SkeletonBox className="h-10 w-full" />
            <SkeletonBox className="h-10 w-full" />
          </div>
          <SkeletonBox className="h-11 w-full" />
        </div>
      </Section>

      <Section title="Table row" hint="Used in: /portfolio, admin lists.">
        <div className="overflow-hidden rounded-2xl border border-border bg-brand-surface">
          <div className="border-b border-border bg-brand-surfaceElev px-4 py-2">
            <SkeletonBox className="h-3 w-24" />
          </div>
          <SkeletonStack count={5} gap="0" className="divide-y divide-border">
            <div className="grid grid-cols-[1fr_120px_100px] items-center gap-3 px-4 py-3">
              <div className="flex items-center gap-3">
                <SkeletonCircle size={28} />
                <SkeletonBox className="h-3.5 w-32" />
              </div>
              <SkeletonBox className="h-3 w-20 justify-self-end" />
              <SkeletonBox className="h-3 w-16 justify-self-end" />
            </div>
          </SkeletonStack>
        </div>
      </Section>

      <header className="border-t border-border pt-8">
        <h2 className="font-display text-2xl font-bold text-brand-textPrimary">
          Route-level skeletons
        </h2>
        <p className="mt-2 text-brand-textSecondary">
          Full-page skeleton compositions. Open each in a second browser window beside the real
          route to A/B the shape match — chart height, trade-panel rhythm, hero spacing.
        </p>
      </header>

      <Section
        title="/s/[ticker] — StockPageSkeleton"
        hint={
          <>
            Side-by-side test: open the real{' '}
            <Link href="/markets" className="text-brand-lime underline">
              /markets
            </Link>{' '}
            page, click into any stock, and visually compare the shape vs. this skeleton. Watch the
            chart container height, the trade-panel row rhythm, and the price-block vertical
            position in the hero.
          </>
        }
      >
        <StockPageSkeleton />
      </Section>

      <Section
        title="/markets — MarketsSkeleton"
        hint={
          <>
            A/B against{' '}
            <Link href="/markets" className="text-brand-lime underline">
              /markets
            </Link>
            . Watch card min-height (`min-h-[18rem]`) and the price-row + 2-col-stats rhythm.
          </>
        }
      >
        <MarketsSkeleton />
      </Section>

      <Section
        title="/portfolio — PortfolioSkeleton"
        hint={
          <>
            A/B against{' '}
            <Link href="/portfolio" className="text-brand-lime underline">
              /portfolio
            </Link>
            . The 3-card top grid and the holdings divide-y list are the easy parts; check the
            quick-actions card button heights.
          </>
        }
      >
        <PortfolioSkeleton />
      </Section>

      <Section
        title="/leaderboards — LeaderboardsSkeleton"
        hint={
          <>
            A/B against{' '}
            <Link href="/leaderboards" className="text-brand-lime underline">
              /leaderboards
            </Link>
            . Row height (`py-3` × `rounded-xl border`) matters most — that's what determines scroll
            position parity when content swaps in.
          </>
        }
      >
        <LeaderboardsSkeleton />
      </Section>

      <Section
        title="/u/[username] — ProfilePageSkeleton"
        hint={
          <>
            A/B against any profile, e.g.{' '}
            <Link href="/u/jackstein" className="text-brand-lime underline">
              /u/jackstein
            </Link>
            . Hero card has four bands (top / net worth / stat strip / monthly bar) — check each
            band height matches the real page.
          </>
        }
      >
        <ProfilePageSkeleton />
      </Section>

      <Section title="Header + stats" hint="Used in: /u/[username] hero.">
        <div className="overflow-hidden rounded-2xl border border-border bg-brand-surface">
          <div className="flex items-center gap-4 p-6">
            <SkeletonCircle size={72} />
            <div className="flex-1">
              <SkeletonBox className="mb-3 h-7 w-48" />
              <SkeletonBox className="h-3 w-32" />
            </div>
          </div>
          <div className="border-t border-border bg-brand-midnight/40 px-6 py-5">
            <SkeletonBox className="mb-2 h-3 w-20" />
            <SkeletonBox className="h-10 w-56" />
          </div>
          <div className="grid grid-cols-3 divide-x divide-border border-t border-border">
            {[0, 1, 2].map((i) => (
              <div key={i} className="px-4 py-4">
                <SkeletonBox className="mb-2 h-3 w-20" />
                <SkeletonBox className="h-5 w-16" />
              </div>
            ))}
          </div>
        </div>
      </Section>
    </main>
  );
}

function Section({
  title,
  hint,
  children,
}: {
  title: string;
  hint: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <section>
      <div className="mb-4">
        <h2 className="font-display text-lg text-brand-textPrimary">{title}</h2>
        <p className="font-body text-xs text-brand-textSecondary">{hint}</p>
      </div>
      {children}
    </section>
  );
}
