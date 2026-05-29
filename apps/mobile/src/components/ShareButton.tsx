import {
  type LeaderboardShareInput,
  type ProfileShareInput,
  type StockShareInput,
  type TradeWinShareInput,
  leaderboardShareMessage,
  profileShareMessage,
  stockShareMessage,
  tradeWinShareMessage,
} from '../lib/share-messages';
import { type ShareSheetMessage, ShareTrigger } from './ShareSheet';

export type ShareMessageInput =
  | { context: 'stock'; data: StockShareInput }
  | { context: 'profile'; data: ProfileShareInput }
  | { context: 'leaderboard'; data: LeaderboardShareInput }
  | { context: 'trade_win'; data: TradeWinShareInput };

type Props = {
  message: ShareMessageInput;
  variant?: 'chip' | 'pill';
};

/**
 * Thin shim around <ShareTrigger />. Converts the typed-by-context
 * `ShareMessageInput` shape into the plain `{body, url, subject}`
 * that the underlying sheet expects, then surfaces the custom share
 * sheet with explicit Copy / Messages / Mail / Twitter targets plus a
 * "More options" fallback to the OS share sheet.
 */
export function ShareButton({ message, variant = 'chip' }: Props) {
  const sheetMessage = buildSheetMessage(message);
  return <ShareTrigger message={sheetMessage} variant={variant} />;
}

function buildSheetMessage(input: ShareMessageInput): ShareSheetMessage {
  switch (input.context) {
    case 'stock':
      return {
        body: stockShareMessage(input.data),
        url: input.data.url,
        subject: `$${input.data.ticker} on Stock Wars`,
        // The API endpoint accepts either the DB id or the ticker as
        // `contextId`; passing the ticker means every call site that
        // surfaces this button already has what it needs to mint a
        // share asset (no plumbing of internal IDs required).
        videoRequest: { context: 'stock', contextId: input.data.ticker },
        // TikTok preview ALWAYS fires for stock shares — the
        // modal is what the user wants to see, not a bounce to
        // tiktok.com. Display name and price fall back to safe
        // defaults when a call site doesn't carry them, so the
        // preview never breaks the flow.
        tikTokPreview: {
          ticker: input.data.ticker,
          displayName: input.data.displayName ?? `$${input.data.ticker}`,
          priceCentiCents: input.data.priceCentiCents ?? '0',
          change24hBps: input.data.change24hBps ?? null,
        },
      };
    case 'profile':
      return {
        body: profileShareMessage(input.data),
        url: input.data.url,
        subject: `@${input.data.username} on Stock Wars`,
        videoRequest: { context: 'profile', contextId: input.data.username },
      };
    case 'leaderboard':
      return {
        body: leaderboardShareMessage(input.data),
        url: input.data.url,
        subject: 'Stock Wars leaderboards',
        // Leaderboards don't have a per-user OG card; the global
        // leaderboard URL pulls the brand OG, which is exactly what
        // we want for the share asset too.
        videoRequest: { context: 'leaderboard', contextId: 'global' },
      };
    case 'trade_win':
      return {
        body: tradeWinShareMessage(input.data),
        url: input.data.url,
        subject: `+$ on $${input.data.ticker}`,
        videoRequest: { context: 'trade_win', contextId: input.data.ticker },
      };
  }
}
