import { SiteHeader } from '@/components/site-header';
import { StockListShell } from '@/components/stock-list-shell';

export const dynamic = 'force-dynamic';

export default function StocksPage() {
  return (
    <main className="flex min-h-screen flex-col">
      <SiteHeader />
      <div className="container py-12">
        <div className="mb-8 flex items-end justify-between gap-4">
          <div>
            <p className="font-mono text-xs uppercase tracking-wider text-brand-textSecondary">
              Markets
            </p>
            <h1 className="font-display text-4xl font-bold text-brand-textPrimary">All stocks</h1>
          </div>
        </div>
        <StockListShell />
      </div>
      <footer className="mt-auto border-t border-border">
        <div className="container flex h-14 items-center justify-between text-xs text-brand-textSecondary">
          <span className="font-mono">stockwars.app</span>
          <span>13+ only · play money only</span>
        </div>
      </footer>
    </main>
  );
}
