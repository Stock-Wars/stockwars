/**
 * Stock Wars candle loader. Pure CSS animation (no JS, no client
 * runtime) — just a row of red/green bars springing up and down via
 * the `candle-tick` keyframes defined in tailwind.config.ts. Each
 * bar gets its own delay so the row reads as a chart printing new
 * candles left-to-right, not a synchronized blink.
 *
 * Renders an inline label by default ("Loading…"). Pass `label={null}`
 * to suppress when used as a glyph inside a button or badge.
 *
 * No JS work happens here, so dropping this into a `loading.tsx`
 * route segment is essentially free — it ships as static markup and
 * the browser runs the animation off the main thread.
 */
const TICK_PATTERN: ReadonlyArray<{ color: 'up' | 'down'; heightPct: number }> = [
  { color: 'up', heightPct: 55 },
  { color: 'down', heightPct: 80 },
  { color: 'up', heightPct: 35 },
  { color: 'up', heightPct: 95 },
  { color: 'down', heightPct: 50 },
  { color: 'up', heightPct: 70 },
  { color: 'down', heightPct: 40 },
];

export function CandleLoader({
  label = 'Loading…',
  className,
}: {
  label?: string | null;
  className?: string;
}) {
  return (
    <output
      aria-live="polite"
      aria-label={label ?? 'Loading'}
      className={`inline-flex flex-col items-center gap-3 ${className ?? ''}`}
    >
      <div className="flex h-16 items-end gap-1.5">
        {TICK_PATTERN.map((bar, i) => (
          <span
            key={`${bar.color}-${i}`}
            className={`block w-2 origin-bottom rounded-sm animate-candle-tick ${
              bar.color === 'up' ? 'bg-brand-up' : 'bg-brand-down'
            }`}
            style={{
              height: `${bar.heightPct}%`,
              // Stagger the keyframe cycle so candles aren't synced —
              // 110ms between bars feels like real tape movement.
              animationDelay: `${i * 110}ms`,
            }}
          />
        ))}
      </div>
      {label ? (
        <span className="font-mono text-[11px] uppercase tracking-wider text-brand-textSecondary">
          {label}
        </span>
      ) : null}
    </output>
  );
}

/**
 * Full-page version. Used by Next.js `loading.tsx` route segments —
 * shows the candle loader centered in a minimum-screen-height
 * surface so route transitions land on a Stock Wars-themed splash
 * instead of a blank white flash.
 */
export function CandleLoaderFullPage({ label }: { label?: string }) {
  return (
    <div className="flex min-h-screen items-center justify-center bg-brand-midnight">
      <CandleLoader label={label ?? 'Loading…'} />
    </div>
  );
}
