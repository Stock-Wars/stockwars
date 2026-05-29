import {
  SkeletonBox,
  SkeletonCircle,
  SkeletonStack,
  SkeletonText,
} from '@/components/skeletons/primitives';

/**
 * Page-level skeleton for /s/[ticker]. Composes five section
 * skeletons inside the exact same `lg:grid-cols-[2fr_1fr]` grid the
 * real `StockDetailShell` uses so there is zero layout shift when
 * the real content streams in.
 *
 * Every height + spacing token here is matched against the real
 * component in `stock-detail-shell.tsx`:
 *  - chart height: `h-[min(70vh,600px)] md:h-[min(75vh,720px)]`
 *    (verbatim from `<StockChart>`)
 *  - trade panel: `rounded-2xl border bg-brand-surface p-5` with
 *    `mb-3` between the tab row (py-2), mode row (py-1.5 inside p-1
 *    track ≈ h-9), label row, input (`py-2 text-lg` ≈ h-11),
 *    helper text, and a `Button size="lg"` (h-11 from button.tsx).
 *  - stats grid: 2x2 with the same `gap-3`.
 *  - listing progress card: `rounded-2xl border p-5` with the same
 *    `h-2 rounded-full` track.
 *  - holders + recent trades cards: same `rounded-2xl p-5` shell.
 *
 * Why a single composite component rather than individual exports:
 * the policy doc allows future per-section reuse via Suspense, but
 * the actual `/s/[ticker]` route is a client shell (audit Flavor B),
 * so the page-level skeleton is what gets rendered at the early-
 * return site. Splitting these into named per-section exports would
 * just be dead code for this route until the architecture changes.
 */
export function StockPageSkeleton() {
  return (
    <div className="grid gap-6 lg:grid-cols-[2fr_1fr] lg:items-start lg:gap-8">
      <HeroSkeleton />
      <ChartSkeleton />
      <RightAsideSkeleton />
      <BelowSkeleton />
    </div>
  );
}

/**
 * Hero row (col-span-2). Mirrors the real hero's flex layout — image
 * on the left, identity in the middle, price block right-aligned on
 * sm+ — so the page header doesn't shift horizontally.
 */
function HeroSkeleton() {
  return (
    <div className="lg:col-span-2 lg:col-start-1 lg:row-start-1">
      <div className="flex flex-col gap-4 sm:flex-row sm:flex-wrap sm:items-start sm:gap-6">
        <div className="flex min-w-0 items-start gap-4 sm:flex-1">
          {/* 80x80 stock image */}
          <SkeletonBox className="h-20 w-20 shrink-0 rounded-2xl" />
          <div className="min-w-0 flex-1 space-y-3">
            {/* "Listed · by @creator" subtitle */}
            <SkeletonBox className="h-3 w-40" />
            {/* h1 display name — 3xl on mobile, 5xl on sm+. Match
                both so the row doesn't jump height at the breakpoint. */}
            <SkeletonBox className="h-9 w-2/3 sm:h-12" />
            {/* $ticker + verified + like + view chips row */}
            <div className="flex flex-wrap items-center gap-2">
              <SkeletonBox className="h-4 w-20" />
              <SkeletonBox className="h-5 w-12 rounded-full" />
              <SkeletonBox className="h-5 w-16 rounded-full" />
              <SkeletonBox className="h-3 w-10" />
            </div>
          </div>
        </div>
        <div className="flex flex-col items-start gap-2 sm:items-end">
          <div className="flex items-center gap-2">
            {/* share + report */}
            <SkeletonBox className="h-7 w-7 rounded-full" />
            <SkeletonBox className="h-7 w-7 rounded-full" />
          </div>
          {/* Price (text-4xl ≈ h-10) */}
          <SkeletonBox className="h-10 w-36" />
          {/* Change badge */}
          <SkeletonBox className="h-5 w-24 rounded-full" />
        </div>
      </div>
    </div>
  );
}

/**
 * Chart card. Outer card is `rounded-2xl border bg-brand-surface
 * p-3`; the canvas itself uses the same responsive min() heights as
 * the real `StockChart` so layout shift is zero on swap.
 */
function ChartSkeleton() {
  return (
    <div className="lg:col-start-1 lg:row-start-2">
      <div className="rounded-2xl border border-border bg-brand-surface p-3">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          {/* Candles/Line toggle pill (~h-8 rounded-md) */}
          <SkeletonBox className="h-8 w-28" />
          {/* Timeframe pill — 7 buttons of ~px-3 py-1 each */}
          <SkeletonBox className="h-8 w-64" />
        </div>
        <SkeletonBox className="h-[min(70vh,600px)] w-full md:h-[min(75vh,720px)]" />
      </div>
    </div>
  );
}

/**
 * Right-side aside: trade panel + 2x2 stats + listing progress.
 * Each row inside the trade panel is sized to the real component's
 * pixel rhythm so when the panel mounts the user doesn't see a
 * vertical jump.
 */
function RightAsideSkeleton() {
  return (
    <aside className="space-y-4 lg:col-start-2 lg:row-start-2">
      <TradePanelSkeleton />
      <div className="grid grid-cols-2 gap-3">
        <StatSkeleton />
        <StatSkeleton />
        <StatSkeleton />
        <StatSkeleton />
      </div>
      <ListingProgressSkeleton />
    </aside>
  );
}

/**
 * Trade panel. The single most heightened skeleton in the layout —
 * if this is off by even a few pixels the user's eye catches the
 * jump when the real form mounts. Heights below are matched to:
 *
 *   buy/sell tabs: `py-2` × `font-display text-sm` ≈ ~h-10 outer
 *   mode toggle:   `p-1` track around `py-1.5 text-xs`  ≈ ~h-9 outer
 *   label row:     `text-[10px]` uppercase           ≈ ~h-3
 *   input:         `py-2 text-lg`                    ≈ ~h-11
 *   helper text:   `text-xs`                         ≈ ~h-3 (mt-2)
 *   submit btn:    `Button size="lg"` (h-11)         ≈ h-11
 */
function TradePanelSkeleton() {
  return (
    <div className="rounded-2xl border border-border bg-brand-surface p-5">
      {/* Buy / Sell tabs */}
      <div className="mb-3 grid h-10 grid-cols-2 overflow-hidden rounded-md border border-border">
        <SkeletonBox className="h-full w-full rounded-none" />
        <SkeletonBox className="h-full w-full rounded-none" />
      </div>
      {/* Dollars / Shares mode toggle */}
      <SkeletonBox className="mb-3 h-9 w-full rounded-md" />
      {/* Label row + MAX chip */}
      <div className="mb-1 flex items-center justify-between">
        <SkeletonBox className="h-3 w-32" />
        <SkeletonBox className="h-5 w-20 rounded-full" />
      </div>
      {/* Input */}
      <SkeletonBox className="mb-2 h-11 w-full" />
      {/* Helper text */}
      <SkeletonBox className="mb-3 h-3 w-2/3" />
      {/* Submit button — Button size="lg" is h-11 per ui/button.tsx */}
      <SkeletonBox className="h-11 w-full" />
    </div>
  );
}

function StatSkeleton() {
  // Mirrors the real <Stat> component used in the 2x2 grid:
  // a small label line above a larger value line, inside a
  // `rounded-2xl border bg-brand-surface p-4` card.
  return (
    <div className="rounded-2xl border border-border bg-brand-surface p-4">
      <SkeletonBox className="mb-2 h-3 w-20" />
      <SkeletonBox className="h-5 w-24" />
    </div>
  );
}

function ListingProgressSkeleton() {
  return (
    <div className="rounded-2xl border border-border bg-brand-surface p-5">
      <div className="mb-2 flex items-center justify-between">
        <SkeletonBox className="h-3 w-32" />
        <SkeletonBox className="h-3 w-12" />
      </div>
      <SkeletonBox className="h-2 w-full rounded-full" />
    </div>
  );
}

/**
 * Below-the-fold sections: chat, top holders, recent trades. Each
 * is its own `rounded-2xl border bg-brand-surface p-5` card with a
 * heading + a list of rows. The exact row count is irrelevant since
 * the cards have inner scroll regions; 5 rows reads as "list, has
 * content" without forcing the user to scroll past it.
 */
function BelowSkeleton() {
  return (
    <div className="space-y-6 lg:col-start-1 lg:row-start-3">
      <CommentsSkeleton />
      <HoldersSkeleton />
      <RecentTradesSkeleton />
    </div>
  );
}

function CommentsSkeleton() {
  return (
    <section className="rounded-2xl border border-border bg-brand-surface p-5">
      <SkeletonBox className="mb-3 h-6 w-16" />
      {/* Comment input — `py-2` text-sm field */}
      <SkeletonBox className="mb-3 h-10 w-full" />
      <SkeletonStack count={4} gap="1.25rem">
        <CommentRowSkeleton />
      </SkeletonStack>
    </section>
  );
}

function CommentRowSkeleton() {
  return (
    <div className="flex items-start gap-3">
      <SkeletonCircle size={32} />
      <div className="flex-1">
        <div className="mb-2 flex items-center gap-2">
          <SkeletonBox className="h-3 w-24" />
          <SkeletonBox className="h-3 w-12" />
        </div>
        <SkeletonText lines={2} widths={['100%', '70%']} />
      </div>
    </div>
  );
}

function HoldersSkeleton() {
  return (
    <div className="rounded-2xl border border-border bg-brand-surface p-5">
      <SkeletonBox className="mb-3 h-6 w-32" />
      <SkeletonStack count={5} gap="0.5rem">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <SkeletonBox className="h-3.5 w-28" />
            <SkeletonBox className="h-4 w-4 rounded-full" />
          </div>
          <SkeletonBox className="h-3 w-12" />
        </div>
      </SkeletonStack>
    </div>
  );
}

function RecentTradesSkeleton() {
  return (
    <div className="rounded-2xl border border-border bg-brand-surface p-5">
      <SkeletonBox className="mb-3 h-6 w-36" />
      <SkeletonStack count={5} gap="0" className="divide-y divide-border">
        <div className="flex items-center justify-between py-2">
          <SkeletonBox className="h-3 w-40" />
          <SkeletonBox className="h-3 w-20" />
        </div>
      </SkeletonStack>
    </div>
  );
}
