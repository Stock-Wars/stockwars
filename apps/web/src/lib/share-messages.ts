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
  /**
   * Whether the viewer is the profile owner. Drives first-person
   * ("i'm at $X net worth") vs third-person ("@alice's profile on
   * Stock Wars") framing — same pattern as `LeaderboardShareInput`
   * and `BadgeShareInput` so a stranger sharing someone else's
   * profile never claims their net worth as their own. Optional
   * with a `false` default to keep the safer framing on call sites
   * that haven't been updated.
   */
  isSelf?: boolean;
};

export type ClanShareInput = {
  /** The clan's URL slug — used to build the deep link. */
  slug: string;
  /** Display name surfaces in the message body for context. */
  name: string;
  /** Surfaced as social proof in some templates. */
  memberCount: number;
  url: string;
};

export type BadgeShareInput = {
  /** Username whose verification collection is being shared. */
  username: string;
  /** Highest tier currently owned, in display-label form. `null`
   *  when the user hasn't earned any verifications yet — the
   *  template flips to a "no badges yet" variant in that case. */
  highestTier: 'Bronze' | 'Silver' | 'Gold' | 'Platinum' | 'Mythic' | null;
  /** Total verifications owned. Surfaces as social proof ("3 of 5
   *  earned") in some templates. */
  ownedCount: number;
  /** Whether the viewer owns this collection. Drives first-person
   *  ("i just hit Gold") vs third-person ("@alice hit Gold")
   *  framing — same misclaim-avoidance as `LeaderboardShareInput`
   *  and the profile share. */
  isSelf: boolean;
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
  // First-person framing only when the viewer is the profile owner.
  // Anyone else shares with third-person copy so a stranger linking
  // someone else's profile to a group chat doesn't end up claiming
  // their net worth as their own.
  if (input.isSelf) {
    return {
      twitter: `i'm at ${dollars} net worth on Stock Wars\n\n${input.url}`,
      discord: `my Stock Wars profile\n${input.url}`,
      imessage: `my stock wars profile\n${input.url}`,
      tiktok: `@${input.username} on Stock Wars\n${input.url}`,
      snapchat: `@${input.username} on Stock Wars\n${input.url}`,
      copy: input.url,
      native: `@${input.username} on Stock Wars`,
    };
  }
  return {
    twitter: `check out @${input.username}'s profile on Stock Wars\n\n${input.url}`,
    discord: `@${input.username} on Stock Wars\n${input.url}`,
    imessage: `check out @${input.username}'s profile on stock wars\n${input.url}`,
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

const badgeMessages = (input: BadgeShareInput): ShareTemplateMap => {
  // "No verifications earned yet" branch — same first-person /
  // third-person split as the populated branches below, but the
  // copy reads as a tease / recruit-the-comp message instead of a
  // flex. The destination card surfaces a "no badges yet" panel
  // so the link previewer doesn't feel half-broken.
  if (input.highestTier === null) {
    if (input.isSelf) {
      return {
        twitter: `grinding for my first Stock Wars verification 🏅\n\n${input.url}`,
        discord: `grinding for my first Stock Wars verification 🏅\n${input.url}`,
        imessage: `come earn some verifications on stock wars with me\n${input.url}`,
        tiktok: `Stock Wars verifications · grinding 🏅\n${input.url}`,
        snapchat: `Stock Wars verifications 🏅\n${input.url}`,
        copy: input.url,
        native: 'Stock Wars verifications',
      };
    }
    return {
      twitter: `@${input.username} hasn't earned any Stock Wars verifications yet\n\n${input.url}`,
      discord: `@${input.username} on Stock Wars — no verifications earned yet\n${input.url}`,
      imessage: `@${input.username} hasn't earned any stock wars verifications yet\n${input.url}`,
      tiktok: `@${input.username} on Stock Wars 🏅\n${input.url}`,
      snapchat: `@${input.username} on Stock Wars\n${input.url}`,
      copy: input.url,
      native: `@${input.username} on Stock Wars`,
    };
  }
  // First-person framing for the collection owner, third-person
  // ("@alice hit Gold") when a stranger fires the same share button.
  // Highest tier headlines the copy because that's the social proof
  // most users want to flex — the OG card shows the full set anyway.
  if (input.isSelf) {
    return {
      twitter: `just hit ${input.highestTier} on Stock Wars 🏅\n\n${input.url}`,
      discord: `i'm up to **${input.highestTier}** on Stock Wars (${input.ownedCount} of 5)\n${input.url}`,
      imessage: `i just hit ${input.highestTier.toLowerCase()} on stock wars 🏅\n${input.url}`,
      tiktok: `${input.highestTier} badge on Stock Wars 🏅\n${input.url}`,
      snapchat: `${input.highestTier} on Stock Wars 🏅\n${input.url}`,
      copy: input.url,
      native: `${input.highestTier} on Stock Wars`,
    };
  }
  return {
    twitter: `@${input.username} hit ${input.highestTier} on Stock Wars 🏅\n\n${input.url}`,
    discord: `@${input.username} is at **${input.highestTier}** on Stock Wars (${input.ownedCount} of 5)\n${input.url}`,
    imessage: `@${input.username} hit ${input.highestTier.toLowerCase()} on stock wars 🏅\n${input.url}`,
    tiktok: `@${input.username} · ${input.highestTier} on Stock Wars 🏅\n${input.url}`,
    snapchat: `@${input.username} · ${input.highestTier} on Stock Wars\n${input.url}`,
    copy: input.url,
    native: `@${input.username} · ${input.highestTier} on Stock Wars`,
  };
};

const clanMessages = (input: ClanShareInput): ShareTemplateMap => {
  return {
    twitter: `${input.name} clan on Stock Wars\n\n${input.url}`,
    discord: `**${input.name}** clan on Stock Wars (${input.memberCount} members)\n${input.url}`,
    imessage: `join my clan on stock wars — ${input.name}\n${input.url}`,
    tiktok: `${input.name} clan on Stock Wars 🛡️\n${input.url}`,
    snapchat: `${input.name} clan on Stock Wars\n${input.url}`,
    copy: input.url,
    native: `${input.name} clan on Stock Wars`,
  };
};

export type ShareMessageInput =
  | { context: 'stock'; data: StockShareInput }
  | { context: 'trade_win'; data: TradeWinShareInput }
  | { context: 'profile'; data: ProfileShareInput }
  | { context: 'leaderboard'; data: LeaderboardShareInput }
  | { context: 'clan'; data: ClanShareInput }
  | { context: 'badge'; data: BadgeShareInput };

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
  const templates = ((): ShareTemplateMap => {
    switch (input.context) {
      case 'stock':
        return stockMessages(input.data);
      case 'trade_win':
        return tradeWinMessages(input.data);
      case 'profile':
        return profileMessages(input.data);
      case 'clan':
        return clanMessages(input.data);
      case 'badge':
        return badgeMessages(input.data);
      case 'leaderboard':
        return leaderboardMessages(input.data);
    }
  })();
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
    case 'clan':
      return input.data.slug;
    case 'badge':
      return `${input.data.username}:${input.data.highestTier ?? 'none'}`;
  }
}

export type { ShareContext };
