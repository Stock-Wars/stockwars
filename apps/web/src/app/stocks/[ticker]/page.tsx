import { permanentRedirect } from 'next/navigation';

// Phase 5: stock detail moved to /s/[ticker]. The shorter path reads better
// in share messages ("stockwars.app/s/LEBRON23") and avoids OG-preview URL
// truncation on tighter platforms. /stocks/create is a sibling route that
// keeps working — Next.js prefers the literal child over the dynamic
// segment so this redirect doesn't shadow it.
export default function LegacyStockTickerRedirect({
  params,
}: {
  params: { ticker: string };
}): never {
  permanentRedirect(`/s/${params.ticker.toUpperCase()}`);
}
