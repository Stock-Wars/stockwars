import { SiteHeader } from '@/components/site-header';
import { StockCreateForm } from '@/components/stock-create-form';

export const dynamic = 'force-dynamic';

export default function CreateStockPage() {
  return (
    <main className="flex min-h-screen flex-col">
      <SiteHeader />
      <div className="container py-12">
        <div className="mb-8">
          <p className="font-mono text-xs uppercase tracking-wider text-brand-textSecondary">
            New stock
          </p>
          <h1 className="font-display text-4xl font-bold text-brand-textPrimary">Launch a stock</h1>
          <p className="mt-2 max-w-xl text-brand-textSecondary">
            Memes, friends, inside jokes — anything goes. $1,000 to launch + $500 first buy. You can
            sell back, you just can&apos;t print money out of nothing.
          </p>
        </div>
        <StockCreateForm />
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
