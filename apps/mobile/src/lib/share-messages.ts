import { formatDollars } from '@stockwars/api-client';

/**
 * Pre-formatted share message bodies. Mobile-only adaptation of
 * apps/web/src/lib/share-messages.ts — keeps the same teen-casual
 * voice + URL-on-own-line shape so OG cards render rich previews in
 * iMessage / WhatsApp / Mail. Mobile only needs the `native` variant
 * (the iOS Share sheet carries the `url` separately and adds it to
 * the preview), so we collapse the per-channel map to a single
 * string per context.
 */

function formatBps(bps: number): string {
  const pct = bps / 100;
  const sign = pct >= 0 ? '+' : '';
  return `${sign}${pct.toFixed(2)}%`;
}

export type StockShareInput = {
  ticker: string;
  change24hBps?: number | null;
  url: string;
  /** Optional context for the in-app TikTok preview modal. Without
   *  these the preview falls back to "—" placeholders, so call
   *  sites that surface ShareButton over a stock detail pass them
   *  through. Markets-feed cards omit them and still get a valid
   *  share (just text-only on TikTok). */
  displayName?: string;
  priceCentiCents?: string | bigint;
};

export type ProfileShareInput = {
  username: string;
  netWorthCents: bigint | string;
  url: string;
};

export type LeaderboardShareInput = {
  rank: number;
  category: string;
  url: string;
  username?: string;
};

export type TradeWinShareInput = {
  ticker: string;
  profitCents: bigint | string;
  url: string;
};

export function stockShareMessage(input: StockShareInput): string {
  const move =
    input.change24hBps != null
      ? `${input.change24hBps >= 0 ? '📈' : '📉'} ${formatBps(input.change24hBps)}`
      : '';
  return `$${input.ticker}${move ? ` ${move}` : ''} on Stock Wars\n${input.url}`;
}

export function profileShareMessage(input: ProfileShareInput): string {
  const nw = formatDollars(input.netWorthCents, { compact: true });
  return `@${input.username} · ${nw} net worth on Stock Wars\n${input.url}`;
}

export function leaderboardShareMessage(input: LeaderboardShareInput): string {
  if (input.rank <= 0) {
    return `Stock Wars leaderboards\n${input.url}`;
  }
  const subject = input.username ? `@${input.username}` : 'this trader';
  return `${subject} is #${input.rank} on the Stock Wars ${input.category} leaderboard\n${input.url}`;
}

export function tradeWinShareMessage(input: TradeWinShareInput): string {
  const dollars = formatDollars(input.profitCents);
  return `+${dollars} on $${input.ticker} on Stock Wars 🚀\n${input.url}`;
}
