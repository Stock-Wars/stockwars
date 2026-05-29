import { cn } from '@/lib/utils';
import type { CSSProperties, ReactNode } from 'react';

/**
 * Skeleton primitives. Used by every route-level / section-level
 * skeleton to compose shape-matched placeholders for in-flight data.
 *
 * Rules baked in here so individual skeletons stay consistent:
 *
 *  - One pulsing grey: `bg-white/10`. Tailwind's `animate-pulse`
 *    drives the opacity oscillation. NO brand colors — skeletons are
 *    placeholders, not decoration (see docs/loading-policy.md).
 *  - All primitives render the same structure regardless of theme;
 *    they are calibrated for the dark `bg-brand-midnight` /
 *    `bg-brand-surface` backgrounds the rest of the app uses.
 *  - Every primitive accepts a `className` so individual skeletons
 *    can tune layout without forking the primitive.
 *  - Pure server components — no `'use client'`, no JS work — so
 *    they ship as static markup with zero hydration cost.
 *
 * The fifth "primitive" you might expect (animated wave shimmer) is
 * intentionally not here. Tailwind's `animate-pulse` is the only
 * animation primitive allowed by the policy (no new deps).
 */

const SKELETON_BASE = 'bg-white/10 animate-pulse';

/**
 * Generic rounded rectangle. The workhorse — most other primitives
 * compose this. Default radius is `md` so it pairs visually with
 * Stock Wars' card surfaces (which use `lg`/`2xl`). Override via
 * `className` when matching a specific shape (e.g. a circle wrapped
 * in a square card needs `rounded-full`).
 */
export function SkeletonBox({ className }: { className?: string }) {
  return <div aria-hidden className={cn(SKELETON_BASE, 'rounded-md', className)} />;
}

/**
 * Stacked text bars. Defaults to a natural "last-line-shorter" feel
 * when `widths` is omitted so callers can just pass `lines={n}` and
 * get something reasonable. Pass explicit widths (`["80%", "60%"]`)
 * to mimic specific copy.
 *
 * Line height (`h-3`) and gap (`gap-2`) are tuned for body copy
 * (~14-16px text). For headings, compose `SkeletonBox` directly with
 * a larger height.
 */
export function SkeletonText({
  lines = 1,
  widths,
  className,
}: {
  lines?: number;
  widths?: ReadonlyArray<string>;
  className?: string;
}) {
  const resolved = Array.from({ length: lines }, (_, i) => {
    if (widths && widths[i] !== undefined) return widths[i];
    // Default pattern: every line full-width except the last which
    // tapers to 60%. Reads as "wrapped paragraph" without being
    // identical bars.
    if (lines > 1 && i === lines - 1) return '60%';
    return '100%';
  });
  return (
    <div aria-hidden className={cn('flex flex-col gap-2', className)}>
      {resolved.map((w, i) => (
        <div
          // biome-ignore lint/suspicious/noArrayIndexKey: static layout, indices are stable
          key={i}
          className={cn(SKELETON_BASE, 'h-3 rounded-sm')}
          style={{ width: w }}
        />
      ))}
    </div>
  );
}

/**
 * Circular placeholder. Sized in CSS pixels via the `size` prop —
 * easier to thread through than picking arbitrary Tailwind class
 * strings, and matches how the real avatar components in this app
 * take a numeric `size`.
 */
export function SkeletonCircle({
  size,
  className,
}: {
  size: number;
  className?: string;
}) {
  return (
    <div
      aria-hidden
      className={cn(SKELETON_BASE, 'rounded-full', className)}
      style={{ width: size, height: size }}
    />
  );
}

/**
 * Repeat a row template `count` times with a uniform gap. Cheaper
 * than re-typing `<Row /><Row /><Row />` for lists and keeps the
 * gap consistent. `children` is the row template; the same React
 * subtree is rendered N times (cheap — they're inert markup).
 *
 * `gap` accepts any valid CSS gap value (e.g. `"0.75rem"`, `"12px"`)
 * so callers can match their real list's spacing exactly.
 */
export function SkeletonStack({
  count,
  gap,
  children,
  className,
}: {
  count: number;
  gap: CSSProperties['gap'];
  children: ReactNode;
  className?: string;
}) {
  return (
    <div aria-hidden className={cn('flex flex-col', className)} style={{ gap }}>
      {Array.from({ length: count }, (_, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: static placeholder repetition, indices are stable
        <div key={i}>{children}</div>
      ))}
    </div>
  );
}
