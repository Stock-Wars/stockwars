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
      };
    case 'profile':
      return {
        body: profileShareMessage(input.data),
        url: input.data.url,
        subject: `@${input.data.username} on Stock Wars`,
      };
    case 'leaderboard':
      return {
        body: leaderboardShareMessage(input.data),
        url: input.data.url,
        subject: 'Stock Wars leaderboards',
      };
    case 'trade_win':
      return {
        body: tradeWinShareMessage(input.data),
        url: input.data.url,
        subject: `+$ on $${input.data.ticker}`,
      };
  }
}
