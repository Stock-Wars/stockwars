import { StockBrandingShell } from './stock-branding-shell';

export const dynamic = 'force-dynamic';

export default function StockBrandingEditPage({ params }: { params: { ticker: string } }) {
  return <StockBrandingShell ticker={params.ticker.toUpperCase()} />;
}
