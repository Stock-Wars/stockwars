import { LineChart } from '@/components/waitlist/charts';
import { Eye, Heart, MessageCircle, TrendingUp } from 'lucide-react';

/**
 * Below-the-fold proof sections. Three vignettes that recreate
 * actual product surfaces with realistic-looking launch-day data.
 * Real product > fake mockup, but we don't have a polished
 * production seed yet, so these stand in until the screenshot
 * pipeline lands. Each Mock* component is meant to be replaced
 * by a real screenshot once the seed data is good.
 *
 * All three Mock cards share `CARD_CLASS` (flex h-full flex-col)
 * so the parent grid stretches them to a uniform height — the
 * comments card was naturally tallest before and the other two
 * looked stunted next to it.
 *
 * Showcase ticker is shared across cards 1 and 2 (stock detail
 * + comments) so they read as one cohesive moment in time.
 */

const SHOWCASE = {
  ticker: 'LACROIX',
  display: 'LaCroix',
  priceCents: 4_280,
  changeBps: 1240,
  viewerCount: 12_400,
  likeCount: 8_200,
};

// Quiet 24h move trending up to match SHOWCASE.changeBps (+12.4%).
// The hero up top renders the dramatic +124% candlestick chart; this
// card shows the same stock at a smaller window so the page reads
// as the same product, just zoomed-in versus zoomed-out.
const PRICE_LINE = [
  38.0, 38.4, 38.1, 38.7, 39.2, 39.0, 39.6, 40.1, 40.4, 40.0, 40.6, 41.0, 40.8, 41.4, 41.7, 42.0,
  41.8, 42.2, 42.5, 42.3, 42.6, 42.8,
];

// Comments are modeled on real social-feed comments — handle +
// holder badge + relative timestamp on top, body in the middle,
// `likes · reply` meta below. The PUMP/HOLD/SEND reaction badges
// in the actual app are intentionally NOT surfaced here; they'd
// ride a row of icons we haven't drawn yet, and an ASCII-text
// fallback ("PUMP · 14") read as decorative noise to first-time
// viewers who don't already know what those reactions mean.
const FAKE_COMMENTS = [
  {
    handle: '@maya_g',
    body: 'this is the only one i refuse to sell',
    relative: '5h',
    likes: 14,
  },
  {
    handle: '@sam_dx',
    body: 'down 30% but i still believe',
    relative: '8h',
    likes: 8,
  },
  {
    handle: '@_will4',
    body: 'first hundred bagger of the week',
    relative: '12h',
    likes: 27,
  },
];

const FAKE_TRADERS = [
  { rank: 1, handle: '@kj_traded', netWorthCents: 12_840_500 },
  { rank: 2, handle: '@noah.rps', netWorthCents: 9_120_000 },
  { rank: 3, handle: '@maya_g', netWorthCents: 7_485_300 },
  { rank: 4, handle: '@sam_dx', netWorthCents: 6_220_950 },
  { rank: 5, handle: '@dre_2k', netWorthCents: 4_900_000 },
];

function formatCents(cents: number): string {
  if (cents >= 1_000_000) return `$${(cents / 100_000).toFixed(1)}K`;
  return `$${(cents / 100).toFixed(2)}`;
}

function formatPctFromBps(bps: number): string {
  const pct = bps / 100;
  return `${pct >= 0 ? '+' : ''}${pct.toFixed(1)}%`;
}

function formatCount(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}K`;
  return n.toString();
}

const CARD_CLASS =
  'flex h-full flex-col overflow-hidden rounded-xl border border-border bg-brand-surface';

/**
 * Single-stock detail panel — header (ticker + price + change %),
 * line chart, footer (views + likes + 24h marker). Renders a line
 * chart (not candlesticks) because the hero up top already carries
 * the candlestick visual; pairing the two surfaces gives the page
 * "same product, two timeframes" rather than "we drew the same
 * thing twice."
 */
function MockStockDetail() {
  const up = SHOWCASE.changeBps >= 0;
  return (
    <div className={CARD_CLASS}>
      <div className="flex items-center justify-between border-b border-border px-4 py-3">
        <div>
          <p className="font-display text-sm font-bold text-brand-textPrimary">
            ${SHOWCASE.ticker}
          </p>
          <p className="font-mono text-xs text-brand-textSecondary">{SHOWCASE.display}</p>
        </div>
        <div className="text-right">
          <p className="font-mono text-sm font-bold text-brand-textPrimary">
            {formatCents(SHOWCASE.priceCents)}
          </p>
          <p className={`font-mono text-xs ${up ? 'text-brand-up' : 'text-brand-down'}`}>
            {up ? '+' : ''}
            {formatPctFromBps(SHOWCASE.changeBps)}
          </p>
        </div>
      </div>
      <div className="flex flex-1 items-stretch px-3 py-3">
        <LineChart points={PRICE_LINE} className="h-full w-full" withTipDot={false} />
      </div>
      <div className="flex items-center justify-between border-t border-border px-4 py-3 font-mono text-xs text-brand-textSecondary">
        <span className="inline-flex items-center gap-1.5">
          <Eye className="h-3 w-3" />
          {formatCount(SHOWCASE.viewerCount)}
        </span>
        <span className="inline-flex items-center gap-1.5">
          <Heart className="h-3 w-3" />
          {formatCount(SHOWCASE.likeCount)}
        </span>
        <span className="text-[10px] uppercase tracking-wider">24h</span>
      </div>
    </div>
  );
}

function MockComments() {
  return (
    <div className={CARD_CLASS}>
      <div className="border-b border-border px-4 py-3">
        <p className="font-display text-sm font-bold text-brand-textPrimary">
          ${SHOWCASE.ticker} · Holders
        </p>
      </div>
      <ul className="flex-1 divide-y divide-border">
        {FAKE_COMMENTS.map((row) => (
          <li key={row.handle} className="px-4 py-3">
            <div className="flex items-center gap-2">
              <span className="font-mono text-xs text-brand-textPrimary">{row.handle}</span>
              <span className="rounded-full bg-brand-lime/10 px-2 py-0.5 font-mono text-[10px] uppercase tracking-wider text-brand-lime">
                holder
              </span>
              <span className="font-mono text-[10px] text-brand-textSecondary">
                · {row.relative}
              </span>
            </div>
            <p className="mt-1.5 text-sm text-brand-textPrimary">{row.body}</p>
            <div className="mt-2 flex items-center gap-4 font-mono text-[10px] text-brand-textSecondary">
              <span className="inline-flex items-center gap-1">
                <Heart className="h-3 w-3" />
                {row.likes}
              </span>
              <span className="inline-flex items-center gap-1">
                <MessageCircle className="h-3 w-3" />
                Reply
              </span>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}

function MockTraders() {
  return (
    <div className={CARD_CLASS}>
      <div className="flex items-center justify-between border-b border-border px-4 py-3">
        <p className="font-display text-sm font-bold text-brand-textPrimary">Top Traders</p>
        <p className="font-mono text-[10px] uppercase tracking-wider text-brand-textSecondary">
          Weekly
        </p>
      </div>
      <ul className="flex-1 divide-y divide-border">
        {FAKE_TRADERS.map((row) => {
          const medal =
            row.rank === 1
              ? 'text-brand-gold'
              : row.rank <= 3
                ? 'text-brand-textPrimary'
                : 'text-brand-textSecondary';
          return (
            <li key={row.handle} className="flex items-center gap-3 px-4 py-3">
              <span className={`w-5 font-mono text-xs ${medal}`}>{row.rank}</span>
              <span className="flex-1 font-mono text-sm text-brand-textPrimary">{row.handle}</span>
              {row.rank === 1 ? <TrendingUp className="h-3 w-3 text-brand-up" /> : null}
              <span className="font-mono text-sm text-brand-textPrimary">
                {formatCents(row.netWorthCents)}
              </span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

type ProofProps = {
  caption: string;
  visual: 'stock' | 'comments' | 'traders';
};

export function ProductProofSection({ caption, visual }: ProofProps) {
  const Visual =
    visual === 'stock' ? MockStockDetail : visual === 'comments' ? MockComments : MockTraders;
  return (
    <div className="flex h-full flex-col gap-6">
      <Visual />
      <p className="font-display text-lg leading-snug text-brand-textPrimary md:text-xl">
        {caption}
      </p>
    </div>
  );
}
