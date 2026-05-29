'use client';

import { LandingHeader } from '@/components/landing-header';
import { HeroChart } from '@/components/landing/hero-chart';
import { Reveal } from '@/components/landing/reveal';
import { StartTradingButton } from '@/components/start-trading-button';
import { StockImage } from '@/components/stocks/StockImage';
import { Button } from '@/components/ui/button';
import { DURATIONS, EASES } from '@/lib/motion';
import { ApiClient, type DiscoveryItem, formatDollars, formatPrice } from '@stockwars/api-client';
import { motion } from 'framer-motion';
import {
  ArrowRight,
  Crown,
  Flame,
  Rocket,
  TrendingDown,
  TrendingUp,
  Trophy,
  Zap,
} from 'lucide-react';
import Link from 'next/link';
import { useEffect, useState } from 'react';

/**
 * Lazily-instantiated public API client. The landing page is the
 * only surface that hits the `/api/public/*` namespace from a
 * fully-anonymous browser; everywhere else uses the authed client.
 * `useAppApi` would force Clerk into the bundle here for nothing.
 */
const publicApi = new ApiClient({
  baseUrl: process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3001',
  credentials: 'omit',
});

/**
 * How often the landing page repolls its featured stocks. The
 * server-side discovery cache TTL is 60s, so anything tighter than
 * that just hits the cache; 45s gives us a fresh pull most cycles
 * with a small misalignment buffer. Plus a window-focus refetch
 * so a user who just placed a trade and tabs back sees the new
 * numbers without a hard reload.
 */
const FEATURED_POLL_MS = 45_000;

function useFeaturedStocks(): { items: DiscoveryItem[]; loading: boolean } {
  const [items, setItems] = useState<DiscoveryItem[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    let timer: ReturnType<typeof setInterval> | null = null;

    async function load() {
      try {
        const res = await publicApi.publicFeaturedStocks(12);
        if (cancelled) return;
        setItems(res.items);
      } catch {
        // Swallow — landing page falls back to empty rails. The
        // featured stocks are flavor; the page still converts on
        // the hero CTAs without them.
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    void load();
    timer = setInterval(() => void load(), FEATURED_POLL_MS);

    // Window-focus refetch — if the user trades on /s/[ticker] and
    // tabs back to the landing page, the price should already
    // reflect the move by the time their eyes hit the rail.
    const onFocus = () => void load();
    window.addEventListener('focus', onFocus);

    return () => {
      cancelled = true;
      if (timer) clearInterval(timer);
      window.removeEventListener('focus', onFocus);
    };
  }, []);

  return { items, loading };
}

/**
 * Each ticker row is roughly ~160px wide (ticker + price + change
 * with `gap-12`). To keep the marquee dense across any viewport,
 * each "copy" of the items needs to be at least ~3200px wide
 * — which is `MIN_ITEMS_PER_COPY` worth of rows. We then render
 * exactly TWO copies back-to-back so the CSS animation's
 * `translateX(-50%)` produces a seamless loop with no gap.
 */
const MIN_ITEMS_PER_COPY = 20;

function TickerRow({ items }: { items: ReadonlyArray<DiscoveryItem> }) {
  // Need at least one stock for the rail to mean anything; one
  // alone reads as a static repeat so we still hide it.
  if (items.length < 1) return null;
  const repeats = Math.max(1, Math.ceil(MIN_ITEMS_PER_COPY / items.length));
  const oneCopy = Array.from({ length: repeats }, () => items).flat();
  // Double the (already-padded) copy so the CSS marquee can
  // translate -50% and land on an identical strip — no gap, no
  // visible re-wrap, no stutter.
  const looped = [...oneCopy, ...oneCopy];
  return (
    <div className="overflow-hidden border-y border-border bg-brand-surface/60 backdrop-blur-sm">
      <div className="flex w-max animate-marquee gap-12 py-3 font-mono text-sm">
        {looped.map((it, i) => {
          const bps = it.change24hBps;
          const pct = bps === null ? null : bps / 100;
          const up = pct === null ? null : pct >= 0;
          return (
            <div key={`${it.ticker}-${i}`} className="flex items-center gap-3 whitespace-nowrap">
              <span className="font-display font-bold text-brand-textPrimary">{it.ticker}</span>
              <span className="text-brand-textSecondary">
                {formatPrice(it.currentPriceCentiCents)}
              </span>
              {pct === null || up === null ? (
                <span className="text-brand-textSecondary">flat</span>
              ) : (
                <span
                  className={`flex items-center gap-1 ${up ? 'text-brand-up' : 'text-brand-down'}`}
                >
                  {up ? (
                    <TrendingUp className="h-3.5 w-3.5" />
                  ) : (
                    <TrendingDown className="h-3.5 w-3.5" />
                  )}
                  {up ? '+' : ''}
                  {pct.toFixed(1)}%
                </span>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

function FeaturedStockCard({ stock, index }: { stock: DiscoveryItem; index: number }) {
  // bps → percent for the 24h change. Server returns null when the
  // stock is too young for a 24h baseline; we render "since launch"
  // in that case so the badge never says "N/A".
  const bps = stock.change24hBps;
  const pct = bps === null ? null : bps / 100;
  const up = pct === null ? null : pct >= 0;
  return (
    <motion.div
      initial={{ opacity: 0, y: 24 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, amount: 0.3 }}
      transition={{ duration: DURATIONS.slow, ease: EASES.bouncy, delay: index * 0.06 }}
      whileHover={{ y: -4 }}
      className="group rounded-2xl border border-border bg-brand-surface p-5 transition-colors hover:border-brand-lime/40"
    >
      <Link href={`/s/${stock.ticker}`} className="block">
        <div className="flex items-start gap-3">
          <StockImage ticker={stock.ticker} size={56} className="shrink-0" />
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <div className="font-display text-xl font-bold text-brand-textPrimary">
                {stock.displayName}
              </div>
              {stock.isTrending ? (
                <span className="inline-flex items-center gap-1 rounded-full border border-brand-lime/30 bg-brand-lime/10 px-2 py-0.5 font-mono text-[9px] uppercase tracking-wider text-brand-lime">
                  <Flame size={10} strokeWidth={2.25} />
                  Trending
                </span>
              ) : null}
            </div>
            <div className="font-mono text-xs text-brand-textSecondary">
              ${stock.ticker} · @{stock.creatorUsername}
            </div>
          </div>
        </div>
        <div className="mt-4 flex items-end justify-between">
          <div>
            <div className="font-mono text-[10px] uppercase tracking-wider text-brand-textSecondary">
              Price
            </div>
            <div className="font-mono text-lg text-brand-lime">
              {formatPrice(stock.currentPriceCentiCents)}
            </div>
          </div>
          {pct === null || up === null ? (
            <div className="font-mono text-xs text-brand-textSecondary">flat 24h</div>
          ) : (
            <div
              className={`flex items-center gap-1 font-mono text-sm ${up ? 'text-brand-up' : 'text-brand-down'}`}
            >
              {up ? <TrendingUp size={14} /> : <TrendingDown size={14} />}
              {up ? '+' : ''}
              {pct.toFixed(1)}%
            </div>
          )}
        </div>
        <div className="mt-3 flex items-center justify-between border-t border-border/60 pt-3 font-mono text-[11px] uppercase tracking-wider text-brand-textSecondary">
          <span>{stock.holders.toLocaleString()} holders</span>
          <span>{formatDollars(stock.volume24hCents, { compact: true })} 24h vol</span>
        </div>
      </Link>
    </motion.div>
  );
}

function FeaturedStocksRail({
  items,
  loading,
}: {
  items: ReadonlyArray<DiscoveryItem>;
  loading: boolean;
}) {
  if (loading) {
    // Six skeleton cards keep the section's visual weight stable
    // while the API answers — saves a layout-shift jolt when the
    // real cards land.
    return (
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {Array.from({ length: 6 }).map((_, i) => (
          <div
            // biome-ignore lint/suspicious/noArrayIndexKey: skeleton placeholders, no semantic identity
            key={i}
            className="h-[180px] animate-pulse rounded-2xl border border-border bg-brand-surface/60"
          />
        ))}
      </div>
    );
  }
  if (items.length === 0) {
    // No real stocks yet — say so honestly. The user explicitly
    // didn't want fake placeholders pretending to be live data.
    return (
      <div className="rounded-2xl border border-dashed border-border bg-brand-surface/40 p-10 text-center">
        <p className="font-display text-xl text-brand-textPrimary">No stocks yet — be the first.</p>
        <p className="mt-2 font-body text-sm text-brand-textSecondary">
          Sign up, get $10,000, and launch the first stock on the board.
        </p>
        <div className="mt-6 inline-flex">
          <StartTradingButton />
        </div>
      </div>
    );
  }
  return (
    <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
      {items.map((stock, i) => (
        <FeaturedStockCard key={stock.stockId} stock={stock} index={i} />
      ))}
    </div>
  );
}

const FEATURE_BULLETS = [
  {
    icon: Rocket,
    title: 'Make a stock of anything',
    body: "Memes, friends, your dog, the kid that smells weird. $1,000 to launch. Set the ticker, set the vibe, you're listed.",
  },
  {
    icon: Zap,
    title: 'Trade in real time',
    body: "Live price, live order book, live everything. AMM curve so liquidity's always there — no order book matching, no waiting.",
  },
  {
    icon: Trophy,
    title: 'Climb weekly leaderboards',
    body: 'Top traders, top creators, top stocks. Reset every Monday. Talk smack in your group chat with receipts.',
  },
];

const STEPS = [
  {
    label: 'Step 1',
    title: 'Get $10,000 to start',
    body: 'One tap, no card. We hand you $10K of play money the moment you land.',
  },
  {
    label: 'Step 2',
    title: 'Make a stock of anything',
    body: "A meme. Your friend. The dog two doors down. Whatever's worth a $1,000 listing fee.",
  },
  {
    label: 'Step 3',
    title: 'Trade and climb',
    body: 'Buy, sell, pump, dump. Top the weekly leaderboard, then talk smack about it.',
  },
];

/**
 * Public landing page rendered at `/`. Long-form, conversion-tuned —
 * hero with synthetic chart visual, social-proof ticker, product
 * features, stat counters, how-it-works, featured stocks grid, and
 * a final CTA. Every section fades up the first time it scrolls
 * into view via the shared <Reveal /> wrapper, so the page feels
 * deliberate without paying the "animate on every re-scroll" tax.
 *
 * Brand voice from CLAUDE.md throughout: confident, teen-native,
 * not corpspeak. No "platform" / "exchange" / "broker" — this is
 * a play-money game with a parody dollar skin.
 */
export function LandingPage() {
  const { items: featured, loading } = useFeaturedStocks();

  return (
    <main className="flex min-h-screen flex-col bg-brand-midnight">
      <LandingHeader />

      <TickerRow items={featured} />

      {/* HERO ----------------------------------------------------- */}
      <section className="relative overflow-hidden">
        {/* Subtle radial glow behind the hero — sits below all content
            and never pulls focus. Pure CSS so it costs nothing at
            paint time. */}
        <div
          aria-hidden
          className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_30%_20%,rgba(196,255,0,0.08),transparent_60%)]"
        />
        <div className="container relative grid items-center gap-12 py-20 lg:grid-cols-[1.1fr_1fr] lg:py-28">
          <div>
            <motion.p
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: DURATIONS.slow, ease: EASES.standard }}
              className="mb-5 inline-flex items-center gap-2 rounded-full border border-border bg-brand-surface/80 px-3 py-1 font-mono text-xs uppercase tracking-wider text-brand-textSecondary backdrop-blur"
            >
              <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-brand-lime" />
              Markets are open
            </motion.p>
            {/* TODO(seo): the only <h1> on the landing page. Current
                copy is on-brand but light on search keywords —
                consider a phrasing that includes "meme stock trading
                game" or "stock market game" verbatim. e.g. "The meme
                stock trading game. Trade <lime>anything</lime>."
                Don't ship without sign-off — H1 is brand-load-bearing. */}
            <motion.h1
              initial={{ opacity: 0, y: 16 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: DURATIONS.glacial, ease: EASES.bouncy, delay: 0.05 }}
              className="font-display text-5xl font-bold leading-[1.05] tracking-tight md:text-7xl"
            >
              Trade stocks of <span className="text-brand-lime">anything</span>.
            </motion.h1>
            <motion.p
              initial={{ opacity: 0, y: 16 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: DURATIONS.slow, ease: EASES.standard, delay: 0.15 }}
              className="mt-6 max-w-xl font-body text-lg text-brand-textSecondary md:text-xl"
            >
              Memes. Your friends. Inside jokes. Make a stock, trade it with your group, climb the
              leaderboard.{' '}
              <span className="text-brand-textPrimary">
                No real money. No IRS forms. No boomers.
              </span>
            </motion.p>
            <motion.div
              initial={{ opacity: 0, y: 16 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: DURATIONS.slow, ease: EASES.standard, delay: 0.25 }}
              className="mt-10 flex flex-wrap items-center gap-3"
            >
              <StartTradingButton />
            </motion.div>
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              transition={{ duration: DURATIONS.slow, ease: EASES.standard, delay: 0.4 }}
              className="mt-6 flex flex-wrap items-center gap-x-5 gap-y-1 font-mono text-xs text-brand-textSecondary"
            >
              <span>Get $10,000 to start</span>
              <span>·</span>
              <span>No card required</span>
              <span>·</span>
              <span>13+ only · play money only</span>
            </motion.div>
            <p className="mt-3 text-sm text-brand-textSecondary">
              Already have an account?{' '}
              <Link href="/log-in" className="text-brand-textPrimary hover:text-brand-lime">
                Log in
              </Link>
            </p>
          </div>

          <div className="relative">
            <HeroChart />
          </div>
        </div>
      </section>

      {/* HOW IT WORKS — feature bullets that answer the "what is
          this and why does it matter" question. The header's
          "How it works" link scrolls here. */}
      <section id="how-it-works" className="container scroll-mt-20 py-20 md:py-28">
        <Reveal>
          <p className="font-mono text-xs uppercase tracking-wider text-brand-lime">How it works</p>
          <h2 className="mt-2 max-w-3xl font-display text-3xl font-bold text-brand-textPrimary md:text-5xl">
            Real markets. Fake money. Receipts you can screenshot.
          </h2>
        </Reveal>
        <div className="mt-12 grid gap-6 md:grid-cols-3">
          {FEATURE_BULLETS.map((f, i) => {
            const Icon = f.icon;
            return (
              <Reveal key={f.title} delay={i * 0.08}>
                <div className="group h-full rounded-2xl border border-border bg-brand-surface p-6 transition-colors hover:border-brand-lime/40">
                  <div className="mb-4 inline-flex h-10 w-10 items-center justify-center rounded-xl bg-brand-lime/10 text-brand-lime ring-1 ring-brand-lime/20 transition-transform group-hover:scale-110">
                    <Icon size={20} strokeWidth={2.25} />
                  </div>
                  <h3 className="mb-2 font-display text-xl text-brand-textPrimary">{f.title}</h3>
                  <p className="font-body text-sm text-brand-textSecondary">{f.body}</p>
                </div>
              </Reveal>
            );
          })}
        </div>
      </section>

      {/* FEATURED STOCKS ----------------------------------------- */}
      <section
        id="top-stocks"
        className="scroll-mt-20 border-t border-border bg-brand-surface/30 py-20 md:py-28"
      >
        <div className="container">
          <Reveal className="mb-10 flex items-end justify-between gap-4 flex-wrap">
            <div>
              <p className="font-mono text-xs uppercase tracking-wider text-brand-lime">
                What's pumping
              </p>
              <h2 className="mt-2 font-display text-3xl font-bold text-brand-textPrimary md:text-5xl">
                Top stocks right now
              </h2>
            </div>
            <Link
              href="/markets"
              className="hidden items-center gap-1.5 font-mono text-xs uppercase tracking-wider text-brand-textSecondary hover:text-brand-lime sm:inline-flex"
            >
              See all markets
              <ArrowRight size={12} strokeWidth={2.5} />
            </Link>
          </Reveal>
          <FeaturedStocksRail items={featured.slice(0, 6)} loading={loading} />
        </div>
      </section>

      {/* QUICK START — 3-step walkthrough. Separate anchor from
          the bullets above so the header has two distinct
          in-page targets. */}
      <section id="quick-start" className="container scroll-mt-20 py-20 md:py-28">
        <Reveal>
          <p className="font-mono text-xs uppercase tracking-wider text-brand-lime">Quick start</p>
          <h2 className="mt-2 max-w-3xl font-display text-3xl font-bold text-brand-textPrimary md:text-5xl">
            From signup to flexing in 60 seconds.
          </h2>
        </Reveal>
        <ol className="mt-12 grid gap-6 md:grid-cols-3">
          {STEPS.map((s, i) => (
            <Reveal key={s.label} delay={i * 0.08}>
              <li className="relative h-full rounded-2xl border border-border bg-brand-surface p-6 md:p-8">
                <div className="mb-4 font-mono text-xs uppercase tracking-wider text-brand-lime">
                  {s.label}
                </div>
                <h3 className="mb-2 font-display text-2xl text-brand-textPrimary">{s.title}</h3>
                <p className="font-body text-sm text-brand-textSecondary">{s.body}</p>
              </li>
            </Reveal>
          ))}
        </ol>
      </section>

      {/* FINAL CTA ------------------------------------------------ */}
      <section className="border-t border-border">
        <div
          aria-hidden
          className="absolute inset-x-0 -z-0 h-full bg-[radial-gradient(circle_at_50%_30%,rgba(196,255,0,0.12),transparent_60%)]"
        />
        <div className="container relative py-24 md:py-32">
          <Reveal className="mx-auto max-w-3xl text-center">
            <div className="mb-6 inline-flex items-center gap-2 rounded-full border border-brand-lime/40 bg-brand-lime/10 px-3 py-1 font-mono text-xs uppercase tracking-wider text-brand-lime">
              <Crown size={12} strokeWidth={2.5} />
              No card. No bullshit.
            </div>
            <h2 className="font-display text-4xl font-bold leading-tight tracking-tight text-brand-textPrimary md:text-6xl">
              Get <span className="text-brand-lime">$10,000</span> to start.
              <br />
              Pump your friends.
            </h2>
            <p className="mt-6 font-body text-lg text-brand-textSecondary md:text-xl">
              Spin up an account in one tap. Bring nothing but your group chat.
            </p>
            <div className="mt-10 flex flex-wrap items-center justify-center gap-3">
              <StartTradingButton />
              <Link href="/markets">
                <Button size="lg" variant="outline" className="font-display text-base">
                  Browse markets
                </Button>
              </Link>
            </div>
            <p className="mt-6 font-mono text-xs text-brand-textSecondary">
              13+ only · play money only · no real money ever changes hands
            </p>
          </Reveal>
        </div>
      </section>

      <footer className="border-t border-border">
        <div className="container flex flex-wrap items-center justify-between gap-3 py-8 font-mono text-xs text-brand-textSecondary">
          <span>stockwars.app</span>
          <div className="flex items-center gap-4">
            <Link href="/leaderboards" className="hover:text-brand-textPrimary">
              Leaderboards
            </Link>
            <Link href="/markets" className="hover:text-brand-textPrimary">
              Markets
            </Link>
            <Link href="/log-in" className="hover:text-brand-textPrimary">
              Log in
            </Link>
          </div>
          <span>13+ only · play money only</span>
        </div>
      </footer>
    </main>
  );
}
