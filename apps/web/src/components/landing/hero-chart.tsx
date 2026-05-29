'use client';

import { StockImage } from '@/components/stocks/StockImage';
import { DURATIONS, EASES } from '@/lib/motion';
import { AnimatePresence, motion } from 'framer-motion';
import { Eye, Heart } from 'lucide-react';
import dynamic from 'next/dynamic';
import { useEffect, useRef, useState } from 'react';

// lightweight-charts is browser-only and heavy. Keep it out of the
// landing page's SSR bundle and behind a placeholder so first paint
// stays fast — the chart fades in once the lib has loaded.
const HeroDemoChart = dynamic(
  () => import('@/components/landing/hero-demo-chart').then((m) => m.HeroDemoChart),
  { ssr: false, loading: () => <div className="absolute inset-0" /> },
);

/**
 * Mini stock-detail preview for the landing hero. Pure SVG plus a
 * handful of restrained motion touches — never calls an API, never
 * shows real user content. The numbers, holders, and chat lines are
 * all hardcoded seed data so the marketing surface stays fast,
 * privacy-safe, and moderation-safe.
 *
 * The candle column heights are hand-tuned to feel volatile but end
 * on a green up-tick (the conversion-friendly chart shape). The
 * line-mode trace is generated procedurally from the same close
 * prices so both views share one source of truth.
 */

type ChartMode = 'candles' | 'line';

type DemoStock = {
  ticker: string;
  priceLabel: string;
  change24hPct: number;
  volumeLabel: string;
  holders: number;
  athLabel: string;
  likes: number;
  views: number;
  isVerified: boolean;
  topHolders: ReadonlyArray<{ username: string; pct: number }>;
  recentComments: ReadonlyArray<{ username: string; pct: number; body: string }>;
};

const DEMO_STOCK: DemoStock = {
  ticker: 'LEBRON23',
  priceLabel: '$0.0482',
  change24hPct: 47.8,
  volumeLabel: '$1.2M',
  holders: 428,
  athLabel: '$0.0510',
  likes: 2_400,
  views: 18_700,
  isVerified: true,
  topHolders: [
    { username: 'youngsignal', pct: 4.2 },
    { username: 'stocktok_dev', pct: 3.8 },
    { username: 'meme_baron', pct: 3.1 },
  ],
  recentComments: [
    { username: 'meme_baron', pct: 3.1, body: 'going to a milly by EOD' },
    { username: 'stocktok_dev', pct: 3.8, body: 'this just keeps pumping' },
  ],
};

/** Auto-cycle every 4s between candles ↔ line until the user clicks. */
const AUTO_CYCLE_MS = 4_000;

function VerifiedCheckmark({ size = 14 }: { size?: number }) {
  // Inline SVG fallback for the verified badge — until the shared
  // `<VerifiedCheckmark />` component lands in Phase 7, this matches
  // the locked design (lime circle + white check).
  return (
    // biome-ignore lint/a11y/noSvgWithoutTitle: decorative verified badge, hidden from a11y tree
    <svg width={size} height={size} viewBox="0 0 16 16" aria-hidden className="shrink-0">
      <circle cx="8" cy="8" r="8" fill="#C4FF00" />
      <path
        d="M4.5 8.2 L7 10.5 L11.5 5.8"
        fill="none"
        stroke="#0A0E1A"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function ChartModeToggle({
  mode,
  onSelect,
}: {
  mode: ChartMode;
  onSelect: (next: ChartMode) => void;
}) {
  const baseBtn =
    'inline-flex h-11 min-w-[64px] items-center justify-center px-3 font-mono text-[11px] uppercase tracking-wider transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-lime/60 sm:h-8 sm:min-w-[56px]';
  return (
    // biome-ignore lint/a11y/useSemanticElements: a styled segmented toggle, not a form fieldset
    <div
      role="group"
      aria-label="Chart view"
      className="inline-flex overflow-hidden rounded-full border border-border bg-brand-surfaceElev"
    >
      <button
        type="button"
        onClick={() => onSelect('candles')}
        aria-pressed={mode === 'candles'}
        className={`${baseBtn} ${
          mode === 'candles'
            ? 'bg-brand-lime text-brand-midnight'
            : 'text-brand-textSecondary hover:text-brand-textPrimary'
        }`}
      >
        Candles
      </button>
      <button
        type="button"
        onClick={() => onSelect('line')}
        aria-pressed={mode === 'line'}
        className={`${baseBtn} ${
          mode === 'line'
            ? 'bg-brand-lime text-brand-midnight'
            : 'text-brand-textSecondary hover:text-brand-textPrimary'
        }`}
      >
        Line
      </button>
    </div>
  );
}

function formatCount(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}K`;
  return n.toString();
}

/**
 * Like + view counters that quietly tick up to give the demo a
 * "live" feel. The view counter is silent (just changes), the like
 * counter pops a small floating "+1" each time it increments.
 *
 * Random intervals so the two never feel synced. Both use a `mounted`
 * guard so SSR hydration starts from the seed values.
 */
function LiveCounters() {
  const [likes, setLikes] = useState(DEMO_STOCK.likes);
  const [views, setViews] = useState(DEMO_STOCK.views);
  const [userLiked, setUserLiked] = useState(false);
  const [floaters, setFloaters] = useState<ReadonlyArray<{ id: number; amount: number }>>([]);
  const floaterIdRef = useRef(0);

  const pushFloater = (amount: number) => {
    floaterIdRef.current += 1;
    const id = floaterIdRef.current;
    setFloaters((prev) => [...prev, { id, amount }]);
    setTimeout(() => {
      setFloaters((prev) => prev.filter((f) => f.id !== id));
    }, 1_200);
  };

  // biome-ignore lint/correctness/useExhaustiveDependencies: pushFloater is stable for this mount-once animation loop; adding it would needlessly tear down the loop
  useEffect(() => {
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const tick = () => {
      if (cancelled) return;
      const bump = 1 + Math.floor(Math.random() * 3);
      setLikes((n) => n + bump);
      pushFloater(bump);
      const next = 8_000 + Math.random() * 4_000;
      timer = setTimeout(tick, next);
    };
    timer = setTimeout(tick, 8_000 + Math.random() * 4_000);
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, []);

  useEffect(() => {
    const id = setInterval(() => setViews((n) => n + 1 + Math.floor(Math.random() * 4)), 6_000);
    return () => clearInterval(id);
  }, []);

  // The demo has no backend, so a user "like" is just optimistic UI.
  // Tapping toggles the heart on/off and adjusts the visible count by
  // 1 in the matching direction — same chrome as the real product so
  // the marketing surface doesn't lie about how the button behaves.
  const onToggleLike = () => {
    setUserLiked((wasLiked) => {
      if (wasLiked) {
        setLikes((n) => Math.max(0, n - 1));
        return false;
      }
      setLikes((n) => n + 1);
      pushFloater(1);
      return true;
    });
  };

  return (
    <div className="flex items-center gap-3 font-mono text-xs text-brand-textSecondary">
      <button
        type="button"
        onClick={onToggleLike}
        aria-pressed={userLiked}
        aria-label={userLiked ? `Unlike ${DEMO_STOCK.ticker}` : `Like ${DEMO_STOCK.ticker}`}
        className={`relative inline-flex h-11 items-center gap-1.5 rounded-full border px-3 transition-colors sm:h-9 ${
          userLiked
            ? 'border-brand-lime/60 bg-brand-lime/15 text-brand-lime'
            : 'border-border bg-brand-surfaceElev hover:border-brand-lime/40 hover:text-brand-textPrimary'
        }`}
      >
        <Heart size={14} strokeWidth={2.25} fill={userLiked ? 'currentColor' : 'none'} />
        <span>{formatCount(likes)}</span>
        <AnimatePresence>
          {floaters.map((f) => (
            <motion.span
              key={f.id}
              initial={{ opacity: 1, y: 0 }}
              animate={{ opacity: 0, y: -18 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 1, ease: EASES.standard }}
              className="pointer-events-none absolute -top-2 right-3 font-mono text-[10px] text-brand-lime"
            >
              +{f.amount}
            </motion.span>
          ))}
        </AnimatePresence>
      </button>
      <span className="inline-flex h-11 items-center gap-1.5 rounded-full border border-border bg-brand-surfaceElev px-3 sm:h-9">
        <Eye size={14} strokeWidth={2.25} />
        <span>{formatCount(views)}</span>
      </span>
    </div>
  );
}

export function HeroChart() {
  const [mode, setMode] = useState<ChartMode>('candles');
  const [isAutoMode, setIsAutoMode] = useState(true);
  const intervalRef = useRef<ReturnType<typeof setInterval> | null>(null);

  // Auto-cycle the chart view every AUTO_CYCLE_MS until the user
  // clicks either toggle button. After a manual click, the interval
  // is cleared and never restarts for the rest of the session — a
  // page refresh resumes the cycle. Both `isAutoMode = false` and
  // explicit `clearInterval` ensure the loop can't accidentally
  // restart on a re-render.
  useEffect(() => {
    if (!isAutoMode) return;
    intervalRef.current = setInterval(() => {
      setMode((m) => (m === 'candles' ? 'line' : 'candles'));
    }, AUTO_CYCLE_MS);
    return () => {
      if (intervalRef.current) {
        clearInterval(intervalRef.current);
        intervalRef.current = null;
      }
    };
  }, [isAutoMode]);

  const onUserSelect = (next: ChartMode) => {
    setIsAutoMode(false);
    if (intervalRef.current) {
      clearInterval(intervalRef.current);
      intervalRef.current = null;
    }
    setMode(next);
  };

  return (
    <motion.div
      initial={{ opacity: 0, scale: 0.95 }}
      animate={{ opacity: 1, scale: 1 }}
      transition={{ duration: DURATIONS.glacial, ease: EASES.bouncy, delay: 0.2 }}
      className="relative w-full"
    >
      {/* Subtle lime border-glow pulse — keeps the card feeling alive
          without being noisy. Animates the borderColor between two
          lime alphas over 3s, infinite. */}
      <motion.div
        animate={{
          borderColor: [
            'rgba(196, 255, 0, 0.22)',
            'rgba(196, 255, 0, 0.45)',
            'rgba(196, 255, 0, 0.22)',
          ],
        }}
        transition={{ duration: 3, repeat: Number.POSITIVE_INFINITY, ease: 'easeInOut' }}
        className="rounded-3xl border bg-brand-surface p-4 shadow-2xl shadow-brand-lime/5 sm:p-5"
      >
        {/* REGION 1 — HEADER --------------------------------------- */}
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div className="flex items-start gap-3">
            <StockImage ticker={DEMO_STOCK.ticker} size={48} className="shrink-0" />
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-mono text-sm font-bold text-brand-textPrimary">
                  ${DEMO_STOCK.ticker}
                </span>
                {DEMO_STOCK.isVerified ? <VerifiedCheckmark /> : null}
                <span className="rounded-full border border-border bg-brand-surfaceElev px-2 py-0.5 font-mono text-[10px] uppercase tracking-wider text-brand-textSecondary">
                  5m
                </span>
              </div>
              <div className="mt-1 flex items-center gap-2">
                <motion.span
                  animate={{ color: ['#C4FF00', '#F2F4FF', '#C4FF00'] }}
                  transition={{ duration: 0.4, repeat: Number.POSITIVE_INFINITY, repeatDelay: 4.6 }}
                  className="font-mono text-2xl font-bold"
                >
                  {DEMO_STOCK.priceLabel}
                </motion.span>
                <span className="rounded-full bg-brand-up/15 px-2 py-0.5 font-mono text-xs text-brand-up">
                  +{DEMO_STOCK.change24hPct}%
                </span>
              </div>
            </div>
          </div>
          <LiveCounters />
        </div>

        {/* REGION 2 — CHART ---------------------------------------- */}
        {/* Renders the real lightweight-charts surface so the demo
            visually matches what users see on actual stock pages.
            Seeded deterministic candles — no API, no auth. Toggle
            lives ABOVE the chart so it can't overlap the right-axis
            price label (lightweight-charts paints the latest-value
            tag near the top-right and we don't want them stacked). */}
        <div className="mt-4">
          <div className="mb-3 flex justify-end">
            <ChartModeToggle mode={mode} onSelect={onUserSelect} />
          </div>
          <div className="relative h-72 w-full overflow-hidden rounded-xl border border-border bg-brand-midnight sm:h-80 md:h-96">
            <HeroDemoChart mode={mode} />
          </div>
        </div>

        {/* REGION 3 — STATS + ACTIVITY ----------------------------- */}
        <div className="mt-5 grid gap-5 border-t border-border pt-5 md:grid-cols-3">
          {/* Column 1 — Stats */}
          <div className="space-y-3">
            <p className="font-mono text-[10px] uppercase tracking-wider text-brand-lime">Stats</p>
            <dl className="grid grid-cols-3 gap-3 md:grid-cols-1">
              <div>
                <dt className="font-mono text-[10px] uppercase tracking-wider text-brand-textSecondary">
                  Volume
                </dt>
                <dd className="font-mono text-sm text-brand-textPrimary">
                  {DEMO_STOCK.volumeLabel}
                </dd>
              </div>
              <div>
                <dt className="font-mono text-[10px] uppercase tracking-wider text-brand-textSecondary">
                  Holders
                </dt>
                <dd className="font-mono text-sm text-brand-textPrimary">
                  {DEMO_STOCK.holders.toLocaleString()}
                </dd>
              </div>
              <div>
                <dt className="font-mono text-[10px] uppercase tracking-wider text-brand-textSecondary">
                  ATH
                </dt>
                <dd className="font-mono text-sm text-brand-textPrimary">{DEMO_STOCK.athLabel}</dd>
              </div>
            </dl>
          </div>

          {/* Column 2 — Top holders */}
          <div className="space-y-3">
            <p className="font-mono text-[10px] uppercase tracking-wider text-brand-lime">
              Top holders
            </p>
            <ul className="space-y-2">
              {DEMO_STOCK.topHolders.map((h) => (
                <li key={h.username} className="flex items-center gap-2">
                  <StockImage
                    ticker={h.username}
                    size={20}
                    rounded
                    className="shrink-0"
                    alt={`${h.username} avatar`}
                  />
                  <span className="font-mono text-xs text-brand-textPrimary">@{h.username}</span>
                  <span className="font-mono text-[11px] text-brand-textSecondary">
                    · {h.pct.toFixed(1)}%
                  </span>
                </li>
              ))}
            </ul>
            <button
              type="button"
              className="inline-flex h-11 items-center font-mono text-[11px] text-brand-textSecondary hover:text-brand-lime sm:h-auto"
            >
              + 425 more
            </button>
          </div>

          {/* Column 3 — Live chat preview */}
          <div className="space-y-3">
            <p className="font-mono text-[10px] uppercase tracking-wider text-brand-lime">Chat</p>
            <div className="relative">
              <ul className="space-y-3">
                {DEMO_STOCK.recentComments.map((c, i) => (
                  // biome-ignore lint/suspicious/noArrayIndexKey: hardcoded demo data, indices are stable
                  <li key={`comment-${i}`} className="space-y-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="font-mono text-[11px] text-brand-textPrimary">
                        @{c.username}
                      </span>
                      <span className="rounded-full bg-brand-up/20 px-2 py-0.5 font-mono text-[9px] uppercase tracking-wider text-brand-up">
                        holder · {c.pct.toFixed(1)}%
                      </span>
                    </div>
                    <p className="font-body text-xs text-brand-textSecondary">{c.body}</p>
                  </li>
                ))}
              </ul>
              {/* Bottom fade hinting "more comments below" */}
              <div
                aria-hidden
                className="pointer-events-none absolute inset-x-0 bottom-0 h-8 bg-gradient-to-b from-transparent to-brand-surface"
              />
            </div>
          </div>
        </div>
      </motion.div>
    </motion.div>
  );
}
