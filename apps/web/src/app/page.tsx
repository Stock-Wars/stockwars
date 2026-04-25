import { SignInButton } from '@/components/sign-in-button';
import { StartTradingButton } from '@/components/start-trading-button';
import { Button } from '@/components/ui/button';
import { TrendingDown, TrendingUp } from 'lucide-react';

// Renders client components that depend on Clerk env at runtime; skip
// prerender so the build doesn't crash when keys are absent.
export const dynamic = 'force-dynamic';

const TICKER_ITEMS = [
  { ticker: 'GIGACHAD', priceCents: 4_280, changePct: 12.4 },
  { ticker: 'OHIO', priceCents: 1_050, changePct: -3.1 },
  { ticker: 'SKIBIDI', priceCents: 9_870, changePct: 47.8 },
  { ticker: 'LEBRON', priceCents: 23_400, changePct: 2.2 },
  { ticker: 'RIZZ', priceCents: 612, changePct: -8.7 },
  { ticker: 'GYATT', priceCents: 1_540, changePct: 18.3 },
  { ticker: 'SIGMA', priceCents: 3_300, changePct: 5.6 },
  { ticker: 'NPC', priceCents: 88, changePct: -22.0 },
];

function formatPrice(cents: number) {
  return `$${(cents / 100).toFixed(2)}`;
}

function TickerRow() {
  // Duplicated so the marquee loops seamlessly.
  const items = [...TICKER_ITEMS, ...TICKER_ITEMS];
  return (
    <div className="overflow-hidden border-y border-border bg-brand-surface">
      <div className="flex w-max animate-marquee gap-12 py-3 font-mono text-sm">
        {items.map((it, i) => {
          const up = it.changePct >= 0;
          return (
            <div key={`${it.ticker}-${i}`} className="flex items-center gap-3 whitespace-nowrap">
              <span className="font-display font-bold text-brand-textPrimary">{it.ticker}</span>
              <span className="text-brand-textSecondary">{formatPrice(it.priceCents)}</span>
              <span
                className={`flex items-center gap-1 ${up ? 'text-brand-up' : 'text-brand-down'}`}
              >
                {up ? (
                  <TrendingUp className="h-3.5 w-3.5" />
                ) : (
                  <TrendingDown className="h-3.5 w-3.5" />
                )}
                {up ? '+' : ''}
                {it.changePct.toFixed(1)}%
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export default function HomePage() {
  return (
    <main className="flex min-h-screen flex-col">
      <header className="border-b border-border">
        <div className="container flex h-16 items-center justify-between">
          <div className="flex items-center gap-2">
            <div className="h-3 w-3 rounded-sm bg-brand-lime" />
            <span className="font-display text-lg font-bold tracking-tight">Stock Wars</span>
          </div>
          <nav className="hidden items-center gap-6 text-sm text-brand-textSecondary md:flex">
            <span>Markets</span>
            <span>Leaderboard</span>
            <span>How it works</span>
          </nav>
          <SignInButton />
        </div>
      </header>

      <TickerRow />

      <section className="flex flex-1 items-center">
        <div className="container py-24">
          <div className="max-w-3xl">
            <p className="mb-4 inline-flex items-center gap-2 rounded-full border border-border bg-brand-surface px-3 py-1 font-mono text-xs uppercase tracking-wider text-brand-textSecondary">
              <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-brand-lime" />
              Markets are open
            </p>
            <h1 className="font-display text-5xl font-bold leading-tight tracking-tight md:text-7xl">
              Trade stocks of <span className="text-brand-lime">anything</span>.
            </h1>
            <p className="mt-6 max-w-2xl font-body text-lg text-brand-textSecondary md:text-xl">
              Memes. Your friends. Inside jokes. Make a stock, trade it with your group, climb the
              leaderboard. No real money, no IRS forms, no boomers.
            </p>
            <div className="mt-10 flex flex-wrap items-center gap-3">
              <StartTradingButton />
              <Button size="lg" variant="outline" className="font-display text-base">
                See the leaderboard
              </Button>
            </div>
            <p className="mt-4 font-mono text-xs text-brand-textSecondary">
              Get 10,000 cash to start. No card required.
            </p>
          </div>
        </div>
      </section>

      <footer className="border-t border-border">
        <div className="container flex h-14 items-center justify-between text-xs text-brand-textSecondary">
          <span className="font-mono">stockwars.app</span>
          <span>13+ only · play money only</span>
        </div>
      </footer>
    </main>
  );
}
