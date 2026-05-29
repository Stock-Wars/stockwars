'use client';

import { usePageTitle } from '@/components/shell/PageHeaderContext';
import { StockListShell } from '@/components/stock-list-shell';

export default function MarketsPage() {
  usePageTitle('Markets');
  return (
    <div className="container py-12">
      <h1 className="mb-8 font-display text-4xl font-bold text-brand-textPrimary">All stocks</h1>
      <StockListShell />
    </div>
  );
}
