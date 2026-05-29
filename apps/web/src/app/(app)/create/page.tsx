'use client';

import { usePageTitle } from '@/components/shell/PageHeaderContext';
import { StockCreateForm } from '@/components/stock-create-form';

export default function CreateStockPage() {
  usePageTitle('Launch a stock');
  return (
    <div className="container py-12">
      <div className="mb-8">
        <h1 className="font-display text-4xl font-bold text-brand-textPrimary">Launch a stock</h1>
        <p className="mt-2 max-w-xl text-brand-textSecondary">
          Memes, friends, inside jokes — anything goes. $1,000 to launch + $500 first buy. You can
          sell back, you just can&apos;t print money out of nothing.
        </p>
      </div>
      <StockCreateForm />
    </div>
  );
}
