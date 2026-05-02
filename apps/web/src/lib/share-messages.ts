import type { ShareContext, ShareTarget } from '@stockwars/api-client';
import { formatDollars } from '@stockwars/api-client';

/**
 * Phase 5: pre-formatted share messages, one block per context. The
 * iMessage variants are intentionally low-key and lower-case — these
 * are messages teens send to friends, not press releases. Don't
 * sanitize the casual tone (per the Phase 5 plan).
 *
 * One file so copy is easy to tune. Don't scatter share strings
 * across components — every site that fires a share goes through
 * `getShareMessage()`.
 */

export type StockShareInput = {
  ticker: string;
  /** Display name — currently unused in the templates but kept for
   *  future tuning so callers don't have to change shape. */
  name?: string;
  /** Signed basis points. -1234 = -12.34%. Null when the stock is
   *  too young to have a 24h baseline; the templates degrade
   *  gracefully when null. */
  change24hBps: number | null;
  url: string;
};

export type TradeWinShareInput = {
  ticker: string;
  /** Signed cents. The templates show a `+` for wins; losses are
   *  unlikely to use this template (the trade-win modal only fires
   *  on positive realized P&L) but we don't blow up on negative
   *  inputs. */
  profitCents: bigint;
  url: string;
};

export type ProfileShareInput = {
  username: string;
  /** Signed cents. */
  netWorthCents: bigint;
  url: string;
};

export type LeaderboardShareInput = {
  rank: number;
  /** Human-readable: "top traders", "top creators", "top stocks". */
  category: string;
  url: string;
  /**
   * The username being shared. Anyone with the share button can
   * click it — the message is third-person ("@alice is #3 on the
   * traders leaderboard") rather than first-person ("i'm #3..."),
   * which would be a misleading claim if a stranger shared
   * someone else's rank.
   *
   * Optional only because the whole-board share (rank=0) doesn't
   * have a single user to attribute to.
   */
  username?: string;
};

type ShareTemplateMap = Partial<Record<ShareTarget, string>>;

/**
 * Format basis points as a percent string with sign. Mirrors the
 * inline helpers in the OG handlers — duplicated here because this
 * file ships in the client bundle (along with formatDollars from
 * api-client) and we don't want to drag og-utils into the client.
 */
function formatBps(bps: number): string {
  const pct = bps / 100;
  const sign = pct >= 0 ? '+' : '';
  return `${sign}${pct.toFixed(2)}%`;
}

// All non-Twitter templates put the URL on its own line at the end
// of the message. Why: iMessage chooses between "compact pill"
// (apple-touch-icon + title only) and "rich card" (uses og:image)
// based on whether the URL is sandwiched in a sentence vs.
// floating on its own. URL-on-own-line is the strongest hint for
// rich preview while keeping the context teens want to write.
// Twitter/X already has a different convention (a blank line
// before the URL is idiomatic on the platform), so its templates
// were already shaped this way.
const stockMessages = (input: StockShareInput): ShareTemplateMap => {
  const positive = (input.change24hBps ?? 0) >= 0;
  const movePill =
    input.change24hBps !== null ? `${positive ? '📈' : '📉'} ${formatBps(input.change24hBps)}` : '';
  return {
    twitter: `$${input.ticker}${movePill ? ` ${movePill}` : ''} on Stock Wars\n\n${input.url}`,
    discord: `**$${input.ticker}** ${input.change24hBps !== null ? `is ${positive ? 'up' : 'down'} ${formatBps(input.change24hBps).replace('+', '')}` : 'on Stock Wars'}\n${input.url}`,
    imessage: `yo check this out — $${input.ticker} on stock wars\n${input.url}`,
    tiktok: `$${input.ticker} on Stock Wars 👀\n${input.url}`,
    snapchat: `$${input.ticker} on Stock Wars\n${input.url}`,
    copy: input.url,
    native: `$${input.ticker} on Stock Wars`,
  };
};

const tradeWinMessages = (input: TradeWinShareInput): ShareTemplateMap => {
  const dollars = formatDollars(input.profitCents);
  return {
    twitter: `just made +${dollars} on $${input.ticker} 🚀\n\nstart trading on Stock Wars: ${input.url}`,
    discord: `i just made **+${dollars}** on $${input.ticker} on Stock Wars\n${input.url}`,
    imessage: `bro i just made +${dollars} on stock wars 😭\n${input.url}`,
    tiktok: `+${dollars} on $${input.ticker} 📈 stock wars\n${input.url}`,
    snapchat: `+${dollars} on $${input.ticker} 📈 stock wars\n${input.url}`,
    copy: input.url,
    native: `+${dollars} on $${input.ticker}`,
  };
};

const profileMessages = (input: ProfileShareInput): ShareTemplateMap => {
  const dollars = formatDollars(input.netWorthCents, { compact: true });
  return {
    twitter: `i'm at ${dollars} net worth on Stock Wars\n\n${input.url}`,
    discord: `my Stock Wars profile\n${input.url}`,
    imessage: `my stock wars profile\n${input.url}`,
    tiktok: `@${input.username} on Stock Wars\n${input.url}`,
    snapchat: `@${input.username} on Stock Wars\n${input.url}`,
    copy: input.url,
    native: `@${input.username} on Stock Wars`,
  };
};

const leaderboardMessages = (input: LeaderboardShareInput): ShareTemplateMap => {
  // Whole-board share (rank=0 by convention) gets a different
  // copy treatment — there's no single rank to flex, so the
  // message is a "check out the board" framing instead.
  if (input.rank <= 0) {
    return {
      twitter: `the Stock Wars leaderboard is wild rn 👀\n\n${input.url}`,
      discord: `Stock Wars leaderboards\n${input.url}`,
      imessage: `check the stock wars leaderboard\n${input.url}`,
      tiktok: `Stock Wars leaderboard 🏆\n${input.url}`,
      snapchat: `Stock Wars leaderboard\n${input.url}`,
      copy: input.url,
      native: 'Stock Wars leaderboards',
    };
  }
  // Third-person framing. The share button on a row is clickable
  // by anyone — using "i'm" would be a misleading claim when a
  // stranger shares someone else's rank to a group chat.
  // `subject` is the @-handle when we have it, falling back to a
  // generic "this trader" if not (whole-board fallback never hits
  // this branch — guarded above — so the fallback is paranoia).
  const subject = input.username ? `@${input.username}` : 'this trader';
  return {
    twitter: `${subject} is #${input.rank} on the Stock Wars ${input.category} leaderboard\n\n${input.url}`,
    discord: `${subject} is **#${input.rank}** on the Stock Wars ${input.category} leaderboard\n${input.url}`,
    imessage: `${subject} is #${input.rank} on the stock wars ${input.category} board\n${input.url}`,
    tiktok: `${subject} #${input.rank} on Stock Wars 🏆\n${input.url}`,
    snapchat: `${subject} #${input.rank} on Stock Wars\n${input.url}`,
    copy: input.url,
    native: `${subject} · #${input.rank} on Stock Wars`,
  };
};

export type ShareMessageInput =
  | { context: 'stock'; data: StockShareInput }
  | { context: 'trade_win'; data: TradeWinShareInput }
  | { context: 'profile'; data: ProfileShareInput }
  | { context: 'leaderboard'; data: LeaderboardShareInput };

/**
 * Resolve the message template for `(context, target)`.
 *
 * Fallback chain when a target doesn't have a dedicated template:
 *
 *   exact target → `imessage` (short casual variant with URL) →
 *   `native` (no URL — used by navigator.share which carries url
 *   as a separate field) → bare URL.
 *
 * Why `imessage` is the fallback rather than `native`: targets like
 * WhatsApp, Telegram, Reddit need the URL embedded in the text body
 * because their intent URLs don't auto-attach a URL. `native` would
 * give them text without a link.
 */
export function getShareMessage(input: ShareMessageInput, target: ShareTarget): string {
  const templates = (
    input.context === 'stock'
      ? stockMessages(input.data)
      : input.context === 'trade_win'
        ? tradeWinMessages(input.data)
        : input.context === 'profile'
          ? profileMessages(input.data)
          : leaderboardMessages(input.data)
  ) as ShareTemplateMap;
  return templates[target] ?? templates.imessage ?? templates.native ?? input.data.url;
}

/** Resolve the canonical URL out of any share input — the deep link
 *  every target needs even when the message itself doesn't include it. */
export function getShareUrl(input: ShareMessageInput): string {
  return input.data.url;
}

/** Map a `ShareContext` to the analytics field that pairs with it.
 *  Single source of truth so `/api/shares/log` and PostHog stay
 *  in lock-step on the contextId convention. */
export function getShareContextId(input: ShareMessageInput): string {
  switch (input.context) {
    case 'stock':
      return input.data.ticker;
    case 'trade_win':
      return input.data.ticker; // tradeId is one layer deeper, ticker
    // is the entity the message is *about*. The /api/og/trade-win
    // route already encodes the tradeId so we don't lose the link.
    case 'profile':
      return input.data.username;
    case 'leaderboard':
      return `${input.data.category}:${input.data.rank}`;
  }
}

export type { ShareContext };
