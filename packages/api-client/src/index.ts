// Shared API client. Frontends (web, mobile) compose this.
// All cents are returned as numeric strings — convert to bigint at the call site
// when doing arithmetic to keep JSON safe.

export type ApiClientOptions = {
  baseUrl: string;
  getAuthToken?: () => Promise<string | null>;
  // Cookie-based sessions (web with same-origin or credentials: 'include').
  credentials?: RequestCredentials;
};

export type CreateGuestResponse = {
  ticket: string;
  userId: string;
  username: string | null;
};

/** Stock-creation quota usage for the current calendar month (UTC).
 *  `limit` is 10 for free users and 30 for VIPs. `resetAt` is the UTC
 *  start of the next month, when the count rolls back to zero. */
export type MonthlyStockUsage = {
  used: number;
  limit: number;
  resetAt: string;
};

export type MeResponse = {
  user: {
    id: string;
    username: string;
    email: string | null;
    cashBalance: string;
    isAdmin: boolean;
    /** Phase 6 follow-up: read-only admin role. Watchers can see the
     *  admin pages but every mutating endpoint 403s them. */
    isWatcher: boolean;
    hasPurchasedStarterPack: boolean;
    referralCode: string;
    referralCount: number;
    lastDailyClaimAt: string | null;
    streakDays: number;
    createdAt: string;
    accountClaimedAt: string | null;
    cosmeticUnlockedAt: string | null;
    // Phase 6 follow-up: ban state for the BanOverlay. /api/me is the
    // one route the auth middleware lets banned users hit so the
    // client can detect + render the overlay.
    isBanned: boolean;
    banReason: string | null;
    activeBanUntil: string | null;
    // Phase 6.6: comment-only ban window. Surfaced so the BanOverlay
    // can also impassably gate on a comment ban (was a silent
    // server-side block before).
    commentBannedUntil: string | null;
    // Phase 7: VIP entitlement (server-derived from Subscription on
    // every request) + curated cosmetic state. The customization UI
    // gates on `isVip`; the cosmetic fields drive how the user's
    // username renders everywhere via <StyledUsername />.
    isVip: boolean;
    vipUsernameColor: string | null;
    vipUsernameGlow: boolean;
    vipBadgeIds: string[];
    /** VIP-uploaded avatar image URL. When set, the avatar circle
     *  renders this image instead of the lime-tinted initial. */
    profileImageUrl: string | null;
    /** Phase 7 follow-on: live prestige tiers (Mythic only when not
     *  revoked). The user's full collection — drives the showcase. */
    prestigeBadges: PrestigeTier[];
    /** Tier the user equipped (nullable). */
    equippedBadge: PrestigeTier | null;
    /** Server-derived: equipped if owned, else highest live tier.
     *  The single tier rendered next to the username everywhere. */
    effectiveBadge: PrestigeTier | null;
  };
  /** Stock-creation usage for the current UTC month + the cap that
   *  applies to this user's tier. Drives the create-page meter. */
  monthlyStocks: MonthlyStockUsage;
};

export type SessionStartResponse = {
  shouldShowClaimPrompt: boolean;
  balanceCents: string;
  username: string;
  streakDays: number;
};

export type ClaimStreakResponse = {
  amountCents: string;
  streakDays: number;
  nextClaimAt: string;
  balanceCents: string;
};

export type PublicProfile = {
  /** Phase 6: User.id surfaced so the profile page's Report button can
   *  target it. Username → id is already implicitly public via the
   *  leaderboards endpoints; this just avoids a second round-trip. */
  id: string;
  username: string;
  claimed: boolean;
  joinedAt: string;
  stats: {
    stocksCreated: number;
    tradesMade: number;
    /** Phase 5: cents string. Powers the profile OG card stat block. */
    netWorthCents: string;
    /** Phase 5: signed cents string. Sum of RealizedPnl rows for the
     * current week (Sun 00:00 UTC). Negative on a losing week. */
    weeklyRealizedPnlCents: string;
  };
  /** Stock-creation usage for the current UTC month + the cap that
   *  applies to this user's tier (10 free, 30 VIP). Drives the usage
   *  bar on the profile and create-stock pages. */
  monthlyStocks: MonthlyStockUsage;
  // Phase 7 follow-on: cosmetic + prestige plumbing.
  vipUsernameColor: string | null;
  vipUsernameGlow: boolean;
  vipBadgeIds: string[];
  profileImageUrl: string | null;
  prestigeBadges: PrestigeTier[];
  equippedBadge: PrestigeTier | null;
  effectiveBadge: PrestigeTier | null;
};

/**
 * Public clan summary. Same role as PublicProfile / PublicStock — feeds
 * SSR metadata + OG image generation on /clans/[slug]. No member
 * roster or invite state here; that surface stays inside the
 * authenticated `GET /api/clans/:slug` route.
 */
export type PublicClan = {
  slug: string;
  name: string;
  description: string | null;
  imageUrl: string | null;
  memberCount: number;
  visibility: 'PUBLIC' | 'INVITE_ONLY';
  stocksCount: number;
  createdAt: string;
};

/**
 * Phase 5: minimal public stock summary used by SSR `generateMetadata`
 * and by edge-runtime OG image route handlers. Doesn't include
 * viewer-specific fields (no holding, no liked-by-me) — those need
 * auth and would defeat the point of an unauthenticated public route.
 */
export type PublicStock = {
  ticker: string;
  displayName: string;
  description: string | null;
  creatorUsername: string | null;
  /** Centi-cents. Feed into formatPrice for the headline number. */
  priceCentiCents: string;
  /** Integer cents — convenience for callers that want round numbers. */
  priceCents: string;
  marketCapCents: string;
  holderCount: number;
  /** Basis points, signed. Null when the stock is under 24h old. */
  change24hBps: number | null;
  /** Number of trades in the last 24h. < 5 = sparkline is unreliable. */
  tradeCount24h: number;
  status: 'ACTIVE' | 'UNDER_REVIEW' | 'REMOVED' | 'FROZEN' | 'LISTED';
  createdAt: string;
  listedAt: string | null;
};

/** Phase 5: 24h sparkline points for the stock OG card. Each `t` is
 *  unix milliseconds, `p` is integer cents (priceCents). */
export type PublicSparkline = {
  points: Array<{ t: number; p: number }>;
};

/** Phase 5 follow-up: OHLC candle batch for the stock OG card.
 *  Same shape as the authed price-history endpoint (volumes in
 *  dollars, time in unix seconds). The OG renderer reuses these
 *  to draw real candlesticks instead of a flattened line. */
export type PublicCandles = {
  candles: Array<{
    time: number;
    open: number;
    high: number;
    low: number;
    close: number;
    volume: number;
  }>;
  bucketSeconds: number;
};

/** Phase 5: trade-win OG card data. `realizedPnlCents` is null on BUY
 *  trades and on legacy SELLs from before realized P&L was tracked. */
export type PublicTrade = {
  tradeId: string;
  type: 'BUY' | 'SELL';
  ticker: string;
  stockDisplayName: string;
  username: string;
  shares: string;
  totalCents: string;
  feeCents: string;
  realizedPnlCents: string | null;
  createdAt: string;
};

/** Phase 5: leaderboard-rank OG card data. */
export type PublicLeaderboardRank = {
  username: string;
  rank: number;
  category: 'TOP_TRADERS_WEEKLY' | 'TOP_CREATORS_WEEKLY' | 'TOP_STOCKS_WEEKLY';
  metricCents: string;
  metricLabel: string;
};

/** Phase 5 follow-up: a user's stocks-created roster. Subset of
 *  StockDTO sufficient to render the profile-page mini-cards
 *  without a follow-up fetch per stock. */
export type PublicUserStocksResponse = {
  stocks: Array<{
    ticker: string;
    displayName: string;
    priceCentiCents: string;
    marketCapCents: string;
    holderCount: number;
    listed: boolean;
    customImageUrl: string | null;
    customColorPrimary: string | null;
    customColorAccent: string | null;
  }>;
};

/** Phase 5 follow-up: recent public trades for a user. */
export type PublicUserTradesResponse = {
  trades: Array<{
    id: string;
    type: 'BUY' | 'SELL';
    ticker: string;
    stockDisplayName: string;
    shares: string;
    totalCents: string;
    createdAt: string;
    customImageUrl: string | null;
    customColorPrimary: string | null;
    customColorAccent: string | null;
  }>;
};

export type StockDTO = {
  id: string;
  ticker: string;
  displayName: string;
  description: string | null;
  creatorId: string;
  cashIn: string;
  sharesOut: string;
  /** Integer cents. Use `priceCentiCents` for display; this stays for math. */
  priceCents: string;
  /** Centi-cents (1 unit = $0.0001) — feed to formatPrice for sub-penny display. */
  priceCentiCents: string;
  marketCapCents: string;
  /** cashIn high-water mark over the stock's lifetime. */
  maxCashInCents: string;
  /** ATH price in centi-cents — derived from maxCashInCents server-side. */
  athPriceCentiCents: string;
  volume24hCents: string;
  holderCount: number;
  /** Phase 4 follow-up: total likes + unique viewers, denormalized. */
  likeCount: number;
  viewerCount: number;
  status: 'ACTIVE' | 'UNDER_REVIEW' | 'REMOVED' | 'FROZEN' | 'LISTED';
  listingProgressPct: number;
  createdAt: string;
  lastTradedAt: string;
  listedAt: string | null;
  // Phase 7: VIP creator persistence. `isVerified` is the lime-check
  // shown next to the ticker; the custom* fields drive StockImage's
  // tile color + glyph and the optional 200-char description.
  // All four persist across creator's VIP lapses.
  isVerified: boolean;
  customColorPrimary: string | null;
  customColorAccent: string | null;
  customGlyphId: string | null;
  customDescription: string | null;
  /** VIP-uploaded stock tile image URL. When set, the StockImage
   *  renders this instead of the auto-generated tile / palette. */
  customImageUrl: string | null;
};

export type HoldingDTO = {
  id: string;
  userId: string;
  stockId: string;
  shares: string;
  /** Cumulative cash spent on currently-held shares (excludes fees). */
  totalCashSpentCents: string;
  /** Avg cost per share in centi-cents — feed straight to formatPrice. */
  avgCostCentiCents: string;
  createdAt: string;
  updatedAt: string;
};

export type TradeDTO = {
  id: string;
  userId: string;
  stockId: string;
  type: 'BUY' | 'SELL';
  shares: string;
  pricePerShareCents: string;
  totalCents: string;
  feeCents: string;
  createdAt: string;
};

export type StockListResponse = {
  stocks: StockDTO[];
  nextCursor: string | null;
};

export type StockDetailResponse = {
  stock: StockDTO;
  creator: ({ id: string; username: string } & UserCosmeticsBundle) | null;
  topHolders: Array<
    {
      userId: string;
      username: string;
      shares: string;
      pctOfSupply: number;
      isCreator: boolean;
    } & UserCosmeticsBundle
  >;
  concentrationWarning: boolean;
  recentTrades: Array<TradeDTO & { username: string } & UserCosmeticsBundle>;
  /**
   * Price change as a percentage. Always non-null — the window flips between
   * "24h" (stocks > 24h old) and "since_launch" (newer stocks) so the UI
   * never has to render an em-dash. Phase 2.5 v2 Fix 8.
   */
  priceChangePct: number;
  priceChangeWindow: '24h' | 'since_launch';
  /** Integer cents at the launch curve point (post-creator-buy-in). Useful
   * for clients that want to derive their own since-launch %. */
  priceAtLaunchCents: string;
  marketCapCents: string;
  /** The viewer's own position in this stock, if any — powers MAX buttons + P&L. */
  viewerHolding: HoldingDTO | null;
  /**
   * Phase 4: trending boost — true iff this stock is in the top 5% of
   * stocks by 24h cashflow with at least 5 trades in the window.
   * Computed once per cache window in the discovery service so the
   * detail-page check is O(1).
   */
  isTrending: boolean;
  /** Phase 4 follow-up: viewer's own like state on this stock. */
  viewerLiked: boolean;
};

export type CreateStockResponse = {
  stock: StockDTO;
  holding: HoldingDTO;
  balanceCents: string;
};

export type TradeResponse = {
  stock: StockDTO;
  holding: HoldingDTO | null;
  trade: {
    id: string;
    type: 'BUY' | 'SELL';
    shares: string;
    pricePerShareCents: string;
    totalCents: string;
    feeCents: string;
  };
  balanceCents: string;
  graduated: boolean;
  referralPaid: boolean;
  /**
   * Phase 5: only set on SELL trades that cleared BOTH thresholds —
   * realized profit ≥ $50 AND ≥ +25% return on sold cost basis. The
   * frontend uses this to decide whether to fire the trade-win share
   * modal. `null` (or false) means the modal stays closed; the OG
   * route still works for any tradeId.
   */
  winShareEligible: boolean;
  /** Signed cents string. Set on SELLs only — null otherwise. */
  realizedPnlCents: string | null;
};

export type PortfolioResponse = {
  cashBalanceCents: string;
  holdingsValueCents: string;
  netWorthCents: string;
  holdings: Array<{
    holding: HoldingDTO;
    stock: StockDTO;
    marketValueCents: string;
    unrealizedCents: string;
    currentPriceCents: string;
  }>;
};

export type StockListSort = 'newest' | 'market_cap' | 'volume_24h';
export type TradeMode = 'cash' | 'shares';

export type ChartRange = '1m' | '5m' | '15m' | '1h' | '4h' | '1d' | 'all';

/**
 * One OHLC candle. `time` is unix seconds (the chart library's preferred
 * format). Prices and volume are in DOLLARS as JS numbers — sub-penny
 * precision preserved, ready to feed straight into lightweight-charts
 * without any client-side unit conversion.
 */
export type Candle = {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  /** Total cash traded in this bucket, in dollars. */
  volume: number;
};

export type PriceHistoryResponse = {
  candles: Candle[];
  /**
   * Server's bucket size (in seconds) used to produce these candles.
   * Surfaced because ALL view uses adaptive bucketing — the client
   * needs to know which bucket size to use when applying live trade
   * updates so the new candle merges into / extends the right bucket.
   */
  bucketSeconds: number;
};

/**
 * Holder context attached to each comment so the UI can render the
 * "@user · holder · 8.4%" pill without a follow-up fetch. Server
 * computes via batched Holding query at read time (and at write time
 * for live broadcasts).
 */
export type CommentHolderInfo = {
  isHolder: boolean;
  /**
   * Full-precision percent of TOTAL_SUPPLY (matches Top Holders).
   * Format with `formatPctOfSupply` for display — that helper
   * promotes to 4 decimals when below 0.01% so dust holders stay
   * visible. `null` when isHolder === false.
   */
  ownershipPercent: number | null;
};

export type ReactionType = 'SEND' | 'REKT' | 'HOLD' | 'PUMP' | 'DUMP' | 'BAG';

export type ReactionCounts = Record<ReactionType, number>;

export type CommentDTO = {
  id: string;
  body: string;
  createdAt: string;
  parentId: string | null;
  user: { id: string; username: string } & UserCosmeticsBundle;
  holderInfo: CommentHolderInfo;
  /** Number of non-deleted replies. Always 0 for replies (one-level rule). */
  replyCount: number;
  reactions: ReactionCounts;
  /** The viewer's own reaction on this comment, or null. */
  viewerReaction: ReactionType | null;
};

export type ListCommentsResponse = {
  comments: CommentDTO[];
  nextCursor: string | null;
};

export type PostCommentResponse = {
  comment: CommentDTO;
};

export type DeleteCommentResponse = {
  id: string;
};

/**
 * Live socket payloads emitted on the `/stocks` namespace's
 * `stock:<stockId>` room. Subscribe via the existing useStockLive
 * hook (or a dedicated comments-only listener) and react.
 */
export type CommentNewEvent = {
  stockId: string;
  comment: CommentDTO;
};

export type CommentDeletedEvent = {
  stockId: string;
  id: string;
  /** Reply ids cascade-soft-deleted alongside a top-level delete. */
  cascadeIds: string[];
};

/**
 * Reaction totals after a change. `viewerReacted` is intentionally
 * NOT included; clients keep a local `myReactions` map and derive
 * the per-viewer state from it. Saves us from per-socket fan-out.
 */
export type ReactionChangedEvent = {
  stockId: string;
  commentId: string;
  counts: ReactionCounts;
};

// Phase 7 follow-on: prestige badge types.
export type PrestigeTier = 'BRONZE' | 'SILVER' | 'GOLD' | 'PLATINUM' | 'MYTHIC';
export type BadgeEarnSource = 'PAID' | 'GRIND' | 'HYBRID';

export type UserBadgeRow = {
  tier: PrestigeTier;
  earnedVia: BadgeEarnSource;
  earnedAt: string;
  revokedAt: string | null;
};

export type MythicHolderResponse = {
  holder: {
    userId: string;
    username: string;
    earnedAt: string;
  } | null;
};

export type TierProgressResponse = {
  tiers: Array<{
    tier: PrestigeTier;
    owned: boolean;
    earnedAt: string | null;
    earnedVia: BadgeEarnSource | null;
    /** Hard floor — the user MUST meet this. Currently always
     *  net-worth based. `current` and `target` are pre-formatted
     *  strings so the UI doesn't reformat BigInt; `progress` is 0-100
     *  for the locked-tier progress bar. */
    required: {
      label: string;
      current: string;
      target: string;
      progress: number;
      met: boolean;
    };
    /** Supplemental paths — at least one must match. Order is the
     *  display order; the UI shows them as a "one of the following"
     *  list with a check next to met items. */
    anyOf: Array<{
      label: string;
      met: boolean;
    }>;
  }>;
  /** Tier the user explicitly equipped (nullable). */
  equippedBadge: PrestigeTier | null;
  /** Server-derived: equipped if owned, else highest live tier. */
  effectiveBadge: PrestigeTier | null;
};

export type NotificationKind =
  | 'COMMENT_ON_HELD_STOCK'
  | 'REPLY_TO_YOUR_COMMENT'
  | 'REACTION_ON_YOUR_COMMENT'
  | 'BUY_ON_YOUR_STOCK'
  | 'SELL_ON_YOUR_STOCK'
  | 'LEADERBOARD_RANK_TRADER'
  | 'LEADERBOARD_RANK_CREATOR'
  | 'LEADERBOARD_RANK_STOCK'
  | 'LIKE_ON_YOUR_STOCK'
  | 'REFERRAL_PAID'
  | 'STOCK_FORCE_DELETED'
  | 'STRIKE_ISSUED'
  | 'STOCK_FORCE_RENAMED'
  | 'ROLE_CHANGED'
  // Phase 6.6: comment-ban lifecycle + Strike-2 expiry. Honor
  // `notifyAdminActions` server-side; the client just renders.
  | 'COMMENT_BANNED'
  | 'COMMENT_UNBANNED'
  | 'STRIKE_EXPIRED'
  // Admin manually adjusted the user's cash balance. Preview
  // carries the signed amount + admin reason. Honors
  // `notifyAdminActions`.
  | 'BALANCE_ADJUSTED'
  // Phase 7 follow-on: a Stripe purchase completed (currency pack,
  // VIP first invoice, or VIP renewal). Single kind for all three;
  // preview text carries the specifics.
  | 'PURCHASE_COMPLETED'
  // Phase 7 follow-on: prestige badge earned, lost (Mythic transferred
  // away), or regained. Preview text carries the tier + earn path.
  | 'BADGE_EARNED';

/**
 * Per-recipient notification preferences. `notificationsEnabled` is
 * the master switch — when false the server suppresses every kind
 * regardless of the per-kind flags. Per-kind flags then gate
 * individual kinds when the master is on.
 */
export type NotificationPrefs = {
  notificationsEnabled: boolean;
  notifyCommentsOnHeldStock: boolean;
  notifyRepliesToYourComment: boolean;
  notifyReactionsOnYourComment: boolean;
  notifyBuysOfYourStock: boolean;
  notifySellsOfYourStock: boolean;
  /**
   * Covers all three LEADERBOARD_RANK_* kinds (TRADER, CREATOR,
   * STOCK). One toggle for "leaderboard nudges" — splitting it
   * three ways is overkill.
   */
  notifyLeaderboardAppearances: boolean;
  /** Phase 4 follow-up: gates LIKE_ON_YOUR_STOCK notifications. */
  notifyLikesOnYourStock: boolean;
  /** Phase 5: gates REFERRAL_PAID notifications. */
  notifyReferralPayouts: boolean;
};

export type NotificationDTO = {
  id: string;
  kind: NotificationKind;
  stockId: string | null;
  stockTicker: string | null;
  commentId: string | null;
  actorId: string | null;
  actorName: string | null;
  preview: string | null;
  reactionType: ReactionType | null;
  readAt: string | null;
  createdAt: string;
};

export type NotificationListResponse = {
  notifications: NotificationDTO[];
  nextCursor: string | null;
  unreadCount: number;
};

export type NotificationNewEvent = {
  notification: NotificationDTO;
};

export type ReactionUpdateResponse = {
  commentId: string;
  counts: ReactionCounts;
  viewerReaction: ReactionType | null;
};

// ----- Phase 4: Leaderboards + Discovery -----

export type LeaderboardPeriod = 'all_time' | 'weekly';

/** Stocks-only — `losers` flips the sort so biggest drops lead. */
export type LeaderboardDirection = 'gainers' | 'losers';

export type LeaderboardCategory =
  | 'TOP_TRADERS_WEEKLY'
  | 'TOP_CREATORS_WEEKLY'
  | 'TOP_STOCKS_WEEKLY';

// Phase 7 follow-on: shared cosmetic + prestige fields. Every
// cross-user DTO carries the same shape, so consumers can render
// styled usernames + the equipped-badge inline without per-DTO
// branching. `effectiveBadge` is the one consumers normally render
// — it resolves the equipped pick (or falls back to highest tier)
// server-side.
export type UserCosmeticsBundle = {
  vipUsernameColor: string | null;
  vipUsernameGlow: boolean;
  vipBadgeIds: string[];
  /** VIP-uploaded avatar image URL — null when not set. */
  profileImageUrl: string | null;
  prestigeBadges: PrestigeTier[];
  equippedBadge: PrestigeTier | null;
  effectiveBadge: PrestigeTier | null;
};

export type TraderRow = {
  rank: number;
  userId: string;
  username: string;
  netWorthCents: string;
  /**
   * Net worth gained over the current week
   * (currentNetWorth - snapshotted-at-week-start netWorth).
   * Null on the all-time board; set (signed) on the weekly board.
   */
  weekGainCents: string | null;
} & UserCosmeticsBundle;

export type CreatorRow = {
  rank: number;
  userId: string;
  username: string;
  /**
   * Total cash flowing through the creator's stocks for the
   * requested period. Field name is period-neutral; the period
   * that produced it is implicit in the request param.
   */
  cashInCents: string;
  stocksCount: number;
  /**
   * One representative stock per creator — the one with the most
   * weekly cashflow (or most-recent if tied / all zero). Lets the
   * UI render `$TICKER · Display name · $price` inline without a
   * follow-up fetch.
   */
  topStock: {
    ticker: string;
    displayName: string;
    /** Centi-cents — feed straight into formatPrice. */
    priceCentiCents: string;
  } | null;
} & UserCosmeticsBundle;

export type StockLeaderboardRow = {
  rank: number;
  stockId: string;
  ticker: string;
  displayName: string;
  /** Total weekly cash traded — surfaced as row context regardless of period. */
  volumeCents: string;
  /** Centi-cents — feed straight into formatPrice for sub-penny precision. */
  currentPriceCentiCents: string;
  customImageUrl: string | null;
  customColorPrimary: string | null;
  customColorAccent: string | null;
  /**
   * Price change in basis points over the requested period:
   *   - weekly:    bps vs the latest PriceHistory before weekStart
   *                (or curve-derived launch price for fresh stocks).
   *   - all_time:  bps vs the curve-derived launch price (matches
   *                the stock-detail page's "since launch").
   *
   * Always populated when a baseline is usable; falls back to 0
   * if it would divide by zero. Negative values indicate a loss.
   */
  gainBps: number | null;
};

export type DiscoveryFilter =
  | 'trending'
  | 'top_gainers_24h'
  | 'top_losers_24h'
  | 'most_expensive'
  | 'newly_listed'
  | 'listed';

export type DiscoveryItem = {
  stockId: string;
  ticker: string;
  displayName: string;
  creatorUsername: string;
  /** Centi-cents. Feed straight into formatPrice. */
  currentPriceCentiCents: string;
  /** Basis points: -1234 = -12.34%, +500 = +5%. */
  change24hBps: number;
  volume24hCents: string;
  holders: number;
  /** Phase 4 follow-up: total likes + unique viewers, denormalized. */
  likeCount: number;
  viewerCount: number;
  /** Phase 4 follow-up: viewer's own like state on this stock. */
  viewerLiked: boolean;
  isTrending: boolean;
  listedAt: string | null;
  // Phase 7: lime check + custom branding for stock cards. Persists
  // across creator's VIP lapses (intentional).
  isVerified: boolean;
  customColorPrimary: string | null;
  customColorAccent: string | null;
  customGlyphId: string | null;
  customImageUrl: string | null;
  // Phase 7 follow-on: creator cosmetics + prestige tiers, prefixed
  // so the flat row shape doesn't collide with stock-level
  // `customColor*` (which describes the tile, not the creator).
  creatorVipUsernameColor: string | null;
  creatorVipUsernameGlow: boolean;
  creatorVipBadgeIds: string[];
  creatorProfileImageUrl: string | null;
  creatorPrestigeBadges: PrestigeTier[];
  creatorEquippedBadge: PrestigeTier | null;
  creatorEffectiveBadge: PrestigeTier | null;
};

export type DiscoveryFeedResponse = {
  items: DiscoveryItem[];
  nextCursor: string | null;
};

export type ModCommentRow = {
  id: string;
  body: string;
  createdAt: string;
  parentId: string | null;
  stock: { id: string; ticker: string };
  user: { id: string; username: string; commentBannedUntil: string | null };
  deletedAt: string | null;
};

export type ModLogRow = {
  id: string;
  adminId: string;
  action: string;
  targetId: string;
  reason: string | null;
  createdAt: string;
};

// ----- Phase 6: moderation types -----

export type ReportTargetType = 'STOCK' | 'COMMENT' | 'USER';
export type ReportReason =
  | 'HATE_SPEECH'
  | 'SEXUAL_CONTENT'
  | 'TARGETED_HARASSMENT'
  | 'REAL_PERSON_NONFAMOUS'
  | 'SPAM'
  | 'OTHER';
export type ReportStatus = 'PENDING' | 'APPROVED' | 'REJECTED' | 'DUPLICATE';

/**
 * Polymorphic target snapshot bundled with the queue list response —
 * lets the admin queue render the actual stock/comment/user without
 * an N+1 fetch per row. `kind: 'missing'` covers the (rare) case
 * where the target row was hard-deleted between report and review.
 */
export type ReportTargetSnapshot =
  | {
      kind: 'stock';
      ticker: string;
      displayName: string;
      forceDeletedAt: string | null;
      /** Phase 6 follow-up: stock creator's user id + username, surfaced
       *  so the resolve modal can issue a strike against them on STOCK
       *  reports without an extra fetch. */
      creatorId: string;
      creatorUsername: string | null;
    }
  | {
      kind: 'comment';
      body: string;
      deletedAt: string | null;
      stockTicker: string;
      userId: string;
      username: string;
    }
  | { kind: 'user'; username: string; isBanned: boolean }
  | { kind: 'missing' };

export type ReportListItem = {
  id: string;
  reporterId: string;
  reporter: { id: string; username: string } | null;
  targetType: ReportTargetType;
  targetId: string;
  reason: ReportReason;
  status: ReportStatus;
  detail: string | null;
  resolution: string | null;
  reviewedById: string | null;
  reviewedAt: string | null;
  createdAt: string;
  target: ReportTargetSnapshot;
};

export type AdminListReportsQuery = {
  status?: ReportStatus;
  targetType?: ReportTargetType;
  reason?: ReportReason;
  reporterId?: string;
  cursor?: string;
  limit?: number;
};

/**
 * Row shape for `GET /api/me/reports` — the viewer's own filed
 * moderation reports. Includes the queue state so Settings →
 * Reports can show what's still pending vs. resolved.
 */
export type MyReportRow = {
  id: string;
  targetType: ReportTargetType;
  targetId: string;
  reason: ReportReason;
  status: ReportStatus;
  detail: string | null;
  resolution: string | null;
  createdAt: string;
  reviewedAt: string | null;
};

/**
 * Row shape for `GET /api/me/blocks` — users the viewer has
 * blocked. `reason` is whatever the viewer typed when they hit
 * Block; never surfaced to the blocked party.
 */
export type MyBlockRow = {
  id: string;
  blockedId: string;
  username: string;
  profileImageUrl: string | null;
  createdAt: string;
  reason: string | null;
};

/**
 * Discriminated union for the optional follow-up action when an admin
 * approves a report. The route applies the resolution AND the action
 * in two sequential steps; both surface back to the caller for UI
 * confirmation.
 */
export type AdminReportAction =
  | { kind: 'none' }
  | {
      kind: 'force_delete_stock';
      stockId: string;
      reason: string;
      settleHolders: boolean;
      refundCreator: boolean;
    }
  | { kind: 'delete_comment'; stockId: string; commentId: string; reason: string }
  | {
      kind: 'issue_strike';
      targetUserId: string;
      reason: string;
      evidence?: string | null;
    }
  | {
      kind: 'issue_ban';
      targetUserId: string;
      reason: string;
      /** Ban duration in days. `null` = permanent. */
      days?: number | null;
    };

export type AdminResolveReportBody = {
  status: 'APPROVED' | 'REJECTED' | 'DUPLICATE';
  resolution?: string | null;
  action?: AdminReportAction;
};

export type AdminStrikeRow = {
  id: string;
  level: number;
  reason: string;
  evidence: string | null;
  appliedById: string;
  expiresAt: string | null;
  createdAt: string;
};

export type AdminUserStrikesResponse = {
  user: {
    id: string;
    username: string;
    isBanned: boolean;
    activeBanUntil: string | null;
    commentBannedUntil: string | null;
    strikes: number;
  };
  strikes: AdminStrikeRow[];
};

export type AdminIssueStrikeResponse = {
  strike: {
    id: string;
    level: number;
    expiresAt: string | null;
    createdAt: string;
  };
  activeCount: number;
  user: {
    id: string;
    isBanned: boolean;
    activeBanUntil: string | null;
  };
};

export type AdminForceRenameResponse = {
  stock: {
    id: string;
    ticker: string;
    displayName: string;
    forceRenamedAt: string | null;
    originalTicker: string | null;
    originalName: string | null;
  };
};

export type AdminForceDeleteResponse = {
  stockId: string;
  holdersRefunded: number;
  totalRefundedCents: string;
  creatorRefundedCents: string;
};

export type AdminFeedEvent = {
  id: string;
  kind:
    | 'report_pending'
    | 'report_resolved'
    | 'strike_issued'
    | 'force_delete_stock'
    | 'force_rename_stock'
    | 'adjust_balance';
  at: string;
  summary: string;
};

export type AdminStatsPayload = {
  generatedAt: string;
  active5m: number;
  pendingReports: number;
  probationaryUsers: number;
  activeBans: number;
  stocksCreatedToday: number;
  tradesToday: number;
  signupsToday: number;
  signupsThisWeek: number;
  recentEvents: AdminFeedEvent[];
};

export type AdminStockListRow = {
  id: string;
  ticker: string;
  displayName: string;
  priceCents: string;
  marketCapCents: string;
  volume24hCents: string;
  holderCount: number;
  likeCount: number;
  viewerCount: number;
  status: string;
  forceDeletedAt: string | null;
  forceRenamedAt: string | null;
  originalTicker: string | null;
  createdAt: string;
  creator: { id: string; username: string };
};

export type AdminStockDetailResponse = {
  stock: {
    id: string;
    ticker: string;
    displayName: string;
    description: string | null;
    creator: { id: string; username: string };
    cashIn: string;
    sharesOut: string;
    priceCents: string;
    priceCentiCents: string;
    marketCapCents: string;
    /** Centi-cents (sub-cent precision) — derived from cashIn high-water mark. */
    athPriceCentiCents: string;
    maxCashInCents: string;
    volume24hCents: string;
    holderCount: number;
    likeCount: number;
    viewerCount: number;
    status: string;
    listingProgressPct: number;
    isTrending: boolean;
    forceDeletedAt: string | null;
    forceRenamedAt: string | null;
    originalTicker: string | null;
    originalName: string | null;
    createdAt: string;
    lastTradedAt: string;
    listedAt: string | null;
  };
  topHolders: Array<{
    userId: string;
    username: string;
    shares: string;
    pctOfSupply: number;
    marketValueCents: string;
  }>;
  recentTrades: Array<{
    id: string;
    type: 'BUY' | 'SELL';
    shares: string;
    totalCents: string;
    feeCents: string;
    createdAt: string;
    user: { id: string; username: string };
  }>;
  buyCount: number;
  sellCount: number;
  /** 0..1 — buys / (buys + sells) over the stock's lifetime. */
  buyRatio: number;
  comments: Array<{
    id: string;
    body: string;
    parentId: string | null;
    deletedAt: string | null;
    createdAt: string;
    user: { id: string; username: string };
  }>;
  reportsAgainst: Array<{
    id: string;
    reason: ReportReason;
    status: ReportStatus;
    detail: string | null;
    createdAt: string;
    reporter: { id: string; username: string } | null;
  }>;
};

export type AdminEconomyPayload = {
  generatedAt: string;
  /** SUM(User.cashBalance) excluding the system account, as a string
   *  of cents. Use formatDollars(..., { compact: true }) for the
   *  M/B/T-suffixed display. */
  totalBalanceCents: string;
  userCount: number;
  stockCount: number;
  tradesToday: number;
  buyCount: number;
  sellCount: number;
  /** 0..1 — fraction of today's trades that were BUYs. 0 when no
   *  trades today yet. */
  buyRatio: number;
  /** Total stocks ever created (including force-deleted) divided by
   *  total non-system users. Reflects creation activity, not live
   *  stock count. */
  stocksCreatedPerUser: number;
  topTransactionsToday: Array<{
    id: string;
    userId: string;
    username: string;
    amountCents: string;
    reason: string;
    createdAt: string;
  }>;
};

export type AdminUserListRow = {
  id: string;
  username: string;
  email: string | null;
  cashBalanceCents: string;
  isAdmin: boolean;
  /** Phase 6 follow-up: read-only admin role. */
  isWatcher: boolean;
  isBanned: boolean;
  isDeleted: boolean;
  activeBanUntil: string | null;
  strikes: number;
  createdAt: string;
  accountClaimedAt: string | null;
};

export type AdminRole = 'NONE' | 'WATCHER' | 'ADMIN';

export type AdminUserDetailResponse = {
  user: {
    id: string;
    username: string;
    email: string | null;
    cashBalanceCents: string;
    isAdmin: boolean;
    isBanned: boolean;
    isDeleted: boolean;
    systemAccount: boolean;
    activeBanUntil: string | null;
    commentBannedUntil: string | null;
    strikes: number;
    createdAt: string;
    accountClaimedAt: string | null;
    lastSessionAt: string | null;
    referralCount: number;
    streakDays: number;
  };
  balanceHistory: Array<{
    id: string;
    amountCents: string;
    balanceAfterCents: string;
    reason: string;
    createdAt: string;
  }>;
  trades: Array<{
    id: string;
    type: 'BUY' | 'SELL';
    shares: string;
    totalCents: string;
    feeCents: string;
    createdAt: string;
    stock: {
      id: string;
      /** Live ticker. For force-deleted stocks this is a sentinel
       *  (`_DEL_<id>`) — display layer should fall back to
       *  `originalTicker` whenever `forceDeletedAt` is set. */
      ticker: string;
      displayName: string;
      originalTicker: string | null;
      originalName: string | null;
      forceDeletedAt: string | null;
    };
  }>;
  comments: Array<{
    id: string;
    body: string;
    parentId: string | null;
    deletedAt: string | null;
    createdAt: string;
    stock: { id: string; ticker: string };
  }>;
  likes: Array<{
    id: string;
    createdAt: string;
    stock: { id: string; ticker: string; displayName: string };
  }>;
  reportsAgainst: Array<{
    id: string;
    reason: ReportReason;
    status: ReportStatus;
    detail: string | null;
    createdAt: string;
    reporter: { id: string; username: string } | null;
  }>;
};

// ----- Phase 5: Social layer (referrals, shares) -----

export type ReferralListEntry = {
  /** Referred user's username. Follows merge redirects: when the
   *  original guest signed up and the merge service moved their
   *  data onto a claimed account, this is the LIVE username of
   *  that claimed account. Updates propagate as the user changes
   *  their handle. */
  username: string;
  joinedAt: string;
  /** Has this referred user completed a trade? Bonus pays only on first trade. */
  completedFirstTrade: boolean;
  /** Was the bonus actually paid out yet? Set to true once the
   *  REFERRAL_BONUS Transaction row has landed. */
  bonusPaid: boolean;
  /** True iff the source row is gone AND we couldn't follow a
   *  merge redirect to a live target. Lets the UI render a muted
   *  "deleted account" placeholder instead of a misleading
   *  username. */
  displayIsDeleted: boolean;
};

export type ReferralsResponse = {
  /** The viewer's own referral code — same value as MeResponse.user.referralCode. */
  code: string;
  /** Total cents earned from referral bonuses (REFERRAL_REWARD_CENTS × paid count). */
  totalEarnedCents: string;
  paidCount: number;
  pendingCount: number;
  /** Per-referred-user breakdown. Newest first. */
  entries: ReferralListEntry[];
};

// ----- Pre-launch waitlist -----

export type WaitlistSignupResponse = {
  position: number;
  joinPosition: number;
  referralCode: string;
  referralUrl: string;
  referralCount: number;
  totalSignups: number;
  /** True iff the email already had a row — the response is the
   *  caller's existing entry, no new welcome email was queued. */
  alreadyOnWaitlist: boolean;
};

export type WaitlistStatusResponse = {
  position: number;
  joinPosition: number;
  referralCode: string;
  referralUrl: string;
  referralCount: number;
  totalSignups: number;
};

export type ShareContext = 'stock' | 'profile' | 'trade_win' | 'leaderboard' | 'clan' | 'badge';
export type ShareTarget =
  | 'native'
  | 'imessage'
  | 'discord'
  | 'twitter'
  | 'tiktok'
  | 'snapchat'
  | 'instagram'
  | 'whatsapp'
  | 'telegram'
  | 'reddit'
  | 'mail'
  | 'copy';

// VIP Clans.
export type ClanVisibility = 'PUBLIC' | 'INVITE_ONLY';
export type ClanRole = 'OWNER' | 'ADMIN' | 'MEMBER';

export type ClanDTO = {
  id: string;
  slug: string;
  name: string;
  description: string | null;
  imageUrl: string | null;
  ownerId: string;
  visibility: ClanVisibility;
  memberCount: number;
  createdAt: string;
  updatedAt: string;
  disbandedAt: string | null;
};

export type ClanListEntry = ClanDTO & { stocksCount: number };

export type ClanMemberDTO = {
  userId: string;
  username: string;
  role: ClanRole;
  joinedAt: string;
  profileImageUrl: string | null;
  vipUsernameColor: string | null;
};

export type ClanMessageKind =
  | 'USER'
  | 'SYSTEM_JOIN'
  | 'SYSTEM_LEAVE'
  | 'SYSTEM_KICK'
  | 'SYSTEM_DISBAND';

export type ClanMessageDTO = {
  id: string;
  clanId: string;
  kind: ClanMessageKind;
  body: string;
  createdAt: string;
  author: {
    id: string;
    username: string;
    profileImageUrl: string | null;
  } | null;
  /** When the author joined THIS clan. ISO string. Null when the
   *  author is no longer a member. */
  authorClanJoinedAt: string | null;
  actor: { id: string; username: string } | null;
  subject: { id: string; username: string } | null;
};

export type ClanInviteDTO = {
  id: string;
  clan: {
    id: string;
    slug: string;
    name: string;
    imageUrl: string | null;
    memberCount: number;
  };
  inviter: { id: string; username: string };
  createdAt: string;
};

export type ClanLeaderboardRow = {
  rank: number;
  clanId: string;
  slug: string;
  name: string;
  imageUrl: string | null;
  memberCount: number;
  totalNetWorthCents: string;
};

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly body: unknown,
  ) {
    super(`API ${status}`);
  }
}

export class ApiClient {
  constructor(private readonly opts: ApiClientOptions) {}

  private async request<T>(path: string, init: RequestInit = {}): Promise<T> {
    const headers = new Headers(init.headers);
    // Only advertise a JSON body when we're actually sending one.
    // Without this guard a body-less DELETE would still send
    // `Content-Type: application/json`, and Fastify's body parser
    // would try to JSON.parse the empty payload → SyntaxError → 400.
    if (init.body !== undefined) headers.set('content-type', 'application/json');
    if (this.opts.getAuthToken) {
      const token = await this.opts.getAuthToken();
      if (token) headers.set('authorization', `Bearer ${token}`);
    }
    const res = await fetch(`${this.opts.baseUrl}${path}`, {
      ...init,
      headers,
      credentials: this.opts.credentials ?? 'include',
      // Next.js 14 server-component fetches default to `force-cache`,
      // which silently froze the public profile (and any other
      // SSR-rendered API call) at its first response — admin balance
      // adjustments wouldn't show on /u/<username> until the next
      // redeploy. Opt out by default; specific callers can override
      // by passing `cache` in init.
      cache: init.cache ?? 'no-store',
    });
    const text = await res.text();
    const body = text ? JSON.parse(text) : null;
    if (!res.ok) throw new ApiError(res.status, body);
    return body as T;
  }

  health(): Promise<{ status: string; timestamp: string }> {
    return this.request('/health');
  }

  createGuest(body: { referredByCode?: string } = {}): Promise<CreateGuestResponse> {
    return this.request('/api/auth/create-guest', {
      method: 'POST',
      body: JSON.stringify(body),
    });
  }

  me(): Promise<MeResponse> {
    return this.request('/api/me');
  }

  sessionStart(): Promise<SessionStartResponse> {
    return this.request('/api/me/session-start', { method: 'POST', body: '{}' });
  }

  dismissClaimPrompt(): Promise<{ ok: true }> {
    return this.request('/api/me/dismiss-claim-prompt', { method: 'POST', body: '{}' });
  }

  claimStreak(): Promise<ClaimStreakResponse> {
    return this.request('/api/me/claim-streak', { method: 'POST', body: '{}' });
  }

  publicProfile(username: string): Promise<PublicProfile> {
    return this.request(`/api/public/users/${encodeURIComponent(username)}`);
  }

  publicClan(slug: string): Promise<PublicClan> {
    return this.request(`/api/public/clans/${encodeURIComponent(slug)}`);
  }

  publicUserStocks(username: string): Promise<PublicUserStocksResponse> {
    return this.request(`/api/public/users/${encodeURIComponent(username)}/stocks`);
  }

  publicUserTrades(username: string): Promise<PublicUserTradesResponse> {
    return this.request(`/api/public/users/${encodeURIComponent(username)}/trades`);
  }

  publicStock(ticker: string): Promise<PublicStock> {
    return this.request(`/api/public/stocks/${encodeURIComponent(ticker)}`);
  }

  /**
   * Top-N trending stocks for unauthenticated callers (the landing
   * page's featured rail). Same ranking as the signed-in
   * `discoveryFeed({ filter: 'trending' })` but `viewerLiked` is
   * always `false` (anonymous viewers can't have liked anything).
   */
  publicFeaturedStocks(limit = 10): Promise<{ items: DiscoveryItem[] }> {
    const qs = new URLSearchParams({ limit: String(limit) }).toString();
    return this.request(`/api/public/stocks/featured?${qs}`);
  }

  publicStockSparkline(ticker: string): Promise<PublicSparkline> {
    return this.request(`/api/public/stocks/${encodeURIComponent(ticker)}/sparkline`);
  }

  publicTrade(tradeId: string): Promise<PublicTrade> {
    return this.request(`/api/public/trades/${encodeURIComponent(tradeId)}`);
  }

  publicLeaderboardRank(
    userId: string,
    category = 'top_traders_weekly',
  ): Promise<PublicLeaderboardRank> {
    return this.request(
      `/api/public/users/by-id/${encodeURIComponent(userId)}/leaderboard-rank?category=${encodeURIComponent(category)}`,
    );
  }

  syncFromClerk(): Promise<MeResponse> {
    return this.request('/api/me/sync-from-clerk', { method: 'POST', body: '{}' });
  }

  /**
   * Mint a signed token marking this guest's Postgres user id. The
   * web client persists the returned `token` in localStorage right
   * before signing out, then sends it back via `consumeGuestMerge`
   * after the new account is created so the auto-merge fires across
   * the cross-origin boundary that defeats the cookie path.
   *
   * Server-side: gated to active guests only (rejects 409 for
   * claimed users so a malicious caller can't seed a merge from a
   * non-guest's data).
   */
  markPendingGuestMerge(): Promise<{ ok: true; token: string }> {
    return this.request('/api/me/mark-pending-guest-merge', { method: 'POST', body: '{}' });
  }

  /**
   * Hand a previously-minted guest-merge token back to the server.
   * The new (claimed) account becomes the merge target; the source
   * is decoded from the token's signed payload. Idempotent — a
   * second call with the same token returns `alreadyApplied: true`
   * via the externalRef short-circuit in mergeAccounts.
   */
  consumeGuestMerge(
    token: string,
  ): Promise<{ ok: true; alreadyApplied: boolean; transferred: unknown | null }> {
    return this.request('/api/me/consume-guest-merge', {
      method: 'POST',
      body: JSON.stringify({ token }),
    });
  }

  deleteAccount(): Promise<{ ok: true }> {
    return this.request('/api/me/delete', { method: 'POST', body: '{}' });
  }

  portfolio(): Promise<PortfolioResponse> {
    return this.request('/api/me/portfolio');
  }

  listStocks(
    opts: { sort?: StockListSort; limit?: number; cursor?: string } = {},
  ): Promise<StockListResponse> {
    const params = new URLSearchParams();
    if (opts.sort) params.set('sort', opts.sort);
    if (opts.limit !== undefined) params.set('limit', String(opts.limit));
    if (opts.cursor) params.set('cursor', opts.cursor);
    const qs = params.toString();
    return this.request(`/api/stocks${qs ? `?${qs}` : ''}`);
  }

  getStockByTicker(ticker: string): Promise<StockDetailResponse> {
    return this.request(`/api/stocks/by-ticker/${encodeURIComponent(ticker)}`);
  }

  getStock(stockId: string): Promise<StockDetailResponse> {
    return this.request(`/api/stocks/${encodeURIComponent(stockId)}`);
  }

  createStock(body: {
    ticker: string;
    displayName: string;
    description?: string;
    /** VIP-only: pass-through branding fields. Non-VIP requests are
     *  rejected by the service if any of these are set. */
    customColorPrimary?: string;
    customColorAccent?: string;
    customGlyphId?: string;
    customDescription?: string;
    /** Pre-uploaded blob URL from `uploadPendingStockImage`. */
    customImageUrl?: string;
    /** VIP Clans: scope this stock to a clan. Caller must be a member. */
    clanId?: string;
    /** Toggleable lime checkmark. Defaults true at the service when
     *  the creator is VIP; pass false to launch with the tick off. */
    isVerified?: boolean;
  }): Promise<CreateStockResponse> {
    return this.request('/api/stocks', {
      method: 'POST',
      body: JSON.stringify(body),
    });
  }

  /**
   * Upload a stock tile BEFORE the stock exists. Returns the Vercel
   * Blob URL — pass it as `customImageUrl` to `createStock`. Used by
   * the launch-a-stock form where the stockId isn't known yet.
   */
  uploadPendingStockImage(dataUrl: string): Promise<{ url: string }> {
    return this.request('/api/uploads/pending-stock-image', {
      method: 'POST',
      body: JSON.stringify({ dataUrl }),
    });
  }

  /**
   * Phase 4 follow-up: idempotent view event. First call per
   * (user, stock) increments the public viewer count. Returns the
   * new count + a flag indicating whether this was the first
   * view for the user.
   */
  recordStockView(stockId: string): Promise<{ viewerCount: number; firstView: boolean }> {
    return this.request(`/api/stocks/${encodeURIComponent(stockId)}/view`, {
      method: 'POST',
      body: '{}',
    });
  }

  /**
   * Toggle a like on a stock. Returns the new state so the
   * caller can update its UI without a follow-up fetch.
   */
  toggleStockLike(stockId: string): Promise<{ liked: boolean; likeCount: number }> {
    return this.request(`/api/stocks/${encodeURIComponent(stockId)}/like`, {
      method: 'POST',
      body: '{}',
    });
  }

  buyStock(
    stockId: string,
    body: { mode: TradeMode; amount: string; idempotencyKey?: string },
  ): Promise<TradeResponse> {
    return this.request(`/api/stocks/${encodeURIComponent(stockId)}/buy`, {
      method: 'POST',
      body: JSON.stringify(body),
    });
  }

  sellStock(
    stockId: string,
    body: { mode: TradeMode; amount: string; idempotencyKey?: string },
  ): Promise<TradeResponse> {
    return this.request(`/api/stocks/${encodeURIComponent(stockId)}/sell`, {
      method: 'POST',
      body: JSON.stringify(body),
    });
  }

  priceHistory(stockId: string, range: ChartRange): Promise<PriceHistoryResponse> {
    return this.request(
      `/api/stocks/${encodeURIComponent(stockId)}/price-history?range=${encodeURIComponent(range)}`,
    );
  }

  listComments(
    stockId: string,
    opts: { cursor?: string; limit?: number; parentId?: string } = {},
  ): Promise<ListCommentsResponse> {
    const params = new URLSearchParams();
    if (opts.cursor) params.set('cursor', opts.cursor);
    if (opts.limit !== undefined) params.set('limit', String(opts.limit));
    if (opts.parentId) params.set('parentId', opts.parentId);
    const qs = params.toString();
    return this.request(`/api/stocks/${encodeURIComponent(stockId)}/comments${qs ? `?${qs}` : ''}`);
  }

  postComment(
    stockId: string,
    body: string,
    opts: { parentId?: string | null } = {},
  ): Promise<PostCommentResponse> {
    return this.request(`/api/stocks/${encodeURIComponent(stockId)}/comments`, {
      method: 'POST',
      body: JSON.stringify({ body, parentId: opts.parentId ?? null }),
    });
  }

  deleteComment(stockId: string, commentId: string): Promise<DeleteCommentResponse> {
    return this.request(
      `/api/stocks/${encodeURIComponent(stockId)}/comments/${encodeURIComponent(commentId)}`,
      { method: 'DELETE' },
    );
  }

  setReaction(commentId: string, type: ReactionType | null): Promise<ReactionUpdateResponse> {
    return this.request(`/api/comments/${encodeURIComponent(commentId)}/reaction`, {
      method: 'PUT',
      body: JSON.stringify({ type }),
    });
  }

  listNotifications(
    opts: { cursor?: string; limit?: number } = {},
  ): Promise<NotificationListResponse> {
    const params = new URLSearchParams();
    if (opts.cursor) params.set('cursor', opts.cursor);
    if (opts.limit !== undefined) params.set('limit', String(opts.limit));
    const qs = params.toString();
    return this.request(`/api/notifications${qs ? `?${qs}` : ''}`);
  }

  markNotificationsRead(ids: string[] | 'all'): Promise<{ updated: number }> {
    return this.request('/api/notifications/mark-read', {
      method: 'POST',
      body: JSON.stringify({ ids }),
    });
  }

  deleteNotification(id: string): Promise<{ deleted: number }> {
    return this.request(`/api/notifications/${encodeURIComponent(id)}`, { method: 'DELETE' });
  }

  clearAllNotifications(): Promise<{ deleted: number }> {
    return this.request('/api/notifications', { method: 'DELETE' });
  }

  setEmailDigestEnabled(enabled: boolean): Promise<{ emailDigestEnabled: boolean }> {
    return this.request('/api/users/me/email-digest', {
      method: 'PATCH',
      body: JSON.stringify({ enabled }),
    });
  }

  getNotificationPrefs(): Promise<NotificationPrefs> {
    return this.request('/api/users/me/notification-prefs');
  }

  patchNotificationPrefs(patch: Partial<NotificationPrefs>): Promise<NotificationPrefs> {
    return this.request('/api/users/me/notification-prefs', {
      method: 'PATCH',
      body: JSON.stringify(patch),
    });
  }

  adminBanUserCommenting(
    userId: string,
    args: { until: string | null; reason?: string },
  ): Promise<{ targetUserId: string; commentBannedUntil: string | null }> {
    return this.request(`/api/admin/users/${encodeURIComponent(userId)}/comment-ban`, {
      method: 'POST',
      body: JSON.stringify(args),
    });
  }

  adminListComments(
    opts: { cursor?: string; limit?: number; q?: string } = {},
  ): Promise<{ rows: ModCommentRow[]; nextCursor: string | null }> {
    const params = new URLSearchParams();
    if (opts.cursor) params.set('cursor', opts.cursor);
    if (opts.limit !== undefined) params.set('limit', String(opts.limit));
    if (opts.q) params.set('q', opts.q);
    const qs = params.toString();
    return this.request(`/api/admin/comments${qs ? `?${qs}` : ''}`);
  }

  adminListModLog(opts: { limit?: number } = {}): Promise<{ rows: ModLogRow[] }> {
    const params = new URLSearchParams();
    if (opts.limit !== undefined) params.set('limit', String(opts.limit));
    const qs = params.toString();
    return this.request(`/api/admin/mod-log${qs ? `?${qs}` : ''}`);
  }

  // ----- Phase 7: VIP cosmetics + monetization -----

  patchMyCosmetics(patch: {
    vipUsernameColor?: string | null;
    vipUsernameGlow?: boolean;
    displayBadgeIds?: string[];
  }): Promise<{ ok: true }> {
    return this.request('/api/me/cosmetics', {
      method: 'PATCH',
      body: JSON.stringify(patch),
    });
  }

  // ----- Dev-only: bypass Stripe webhooks for localhost VIP testing.
  //   The server module returns 404 in production. -----

  devGrantVip(plan: 'monthly' | 'yearly' = 'monthly'): Promise<{ ok: true; plan: string }> {
    return this.request('/api/dev/grant-vip', {
      method: 'POST',
      body: JSON.stringify({ plan }),
    });
  }

  devRevokeVip(): Promise<{ ok: true }> {
    return this.request('/api/dev/revoke-vip', { method: 'POST' });
  }

  /**
   * Upload a base64 data URL as the user's profile picture. Server
   * pushes to Vercel Blob, persists the URL on User.profileImageUrl,
   * and returns the public URL. VIP-gated server-side.
   */
  uploadProfileImage(dataUrl: string): Promise<{ url: string }> {
    return this.request('/api/uploads/profile-image', {
      method: 'POST',
      body: JSON.stringify({ dataUrl }),
    });
  }

  clearProfileImage(): Promise<{ ok: true }> {
    return this.request('/api/uploads/profile-image', { method: 'DELETE' });
  }

  /**
   * Upload a base64 data URL as a stock's tile. Caller must be the
   * creator AND VIP. Returns the public URL; the server already
   * persisted it on Stock.customImageUrl.
   */
  uploadStockImage(stockId: string, dataUrl: string): Promise<{ url: string }> {
    return this.request('/api/uploads/stock-image', {
      method: 'POST',
      body: JSON.stringify({ stockId, dataUrl }),
    });
  }

  clearStockImage(stockId: string): Promise<{ ok: true }> {
    return this.request(`/api/uploads/stock-image/${encodeURIComponent(stockId)}`, {
      method: 'DELETE',
    });
  }

  patchStockBranding(
    stockId: string,
    patch: {
      customColorPrimary?: string | null;
      customColorAccent?: string | null;
      customGlyphId?: string | null;
      customDescription?: string | null;
      isVerified?: boolean;
    },
  ): Promise<{ stock: StockDTO }> {
    return this.request(`/api/stocks/${encodeURIComponent(stockId)}/branding`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    });
  }

  startVipCheckout(plan: 'monthly' | 'yearly'): Promise<{ url: string; sessionId: string }> {
    return this.request('/api/checkout/vip', {
      method: 'POST',
      body: JSON.stringify({ plan }),
    });
  }

  startCurrencyPackCheckout(tier: CurrencyPackTier): Promise<{ url: string; sessionId: string }> {
    return this.request('/api/checkout/currency-pack', {
      method: 'POST',
      body: JSON.stringify({ tier }),
    });
  }

  /**
   * Native-SDK bootstrap. Mobile uses these to drive the
   * `@stripe/stripe-react-native` PaymentSheet — Apple Pay / Google
   * Pay come for free, no WebView hosting Stripe's hosted page.
   */
  startVipPaymentSheet(plan: 'monthly' | 'yearly'): Promise<{
    customer: string;
    ephemeralKey: string;
    paymentIntent: string;
    subscriptionId: string;
  }> {
    return this.request('/api/checkout/native/vip', {
      method: 'POST',
      body: JSON.stringify({ plan }),
    });
  }

  startCurrencyPackPaymentSheet(tier: CurrencyPackTier): Promise<{
    customer: string;
    ephemeralKey: string;
    paymentIntent: string;
    paymentIntentId: string;
    amountCents: number;
  }> {
    return this.request('/api/checkout/native/currency-pack', {
      method: 'POST',
      body: JSON.stringify({ tier }),
    });
  }

  /**
   * Self-heal post-PaymentSheet: tells the server the user just
   * paid via the native flow. Server retrieves the Stripe object
   * to verify status='succeeded', then writes the Purchase row +
   * applies the cash grant idempotently — bridging the dev gap
   * where Stripe webhooks don't reach localhost.
   */
  confirmNativeCheckout(
    args:
      | { kind: 'pack'; paymentIntentId: string; tier: CurrencyPackTier }
      | { kind: 'vip'; subscriptionId: string },
  ): Promise<{ ok: true } | { ok: true; plan: string }> {
    return this.request('/api/checkout/native/confirm', {
      method: 'POST',
      body: JSON.stringify(args),
    });
  }

  getMySubscription(): Promise<{ subscription: SubscriptionStatusResponse | null }> {
    return this.request('/api/subscriptions/me');
  }

  cancelMySubscription(): Promise<{ ok: true }> {
    return this.request('/api/subscriptions/cancel', { method: 'POST' });
  }

  resumeMySubscription(): Promise<{ ok: true }> {
    return this.request('/api/subscriptions/resume', { method: 'POST' });
  }

  // ----- User-to-user blocks -----

  /**
   * Block another user. Mutual effect: once the row exists, neither
   * side sees the other's profile, stocks, or comments, and the
   * blocked party can't comment on the blocker's stocks. Idempotent —
   * re-calling refreshes the row's `reason` and `createdAt`.
   */
  blockUser(body: { blockedId: string; reason?: string }): Promise<{ ok: true; id: string }> {
    return this.request('/api/me/blocks', {
      method: 'POST',
      body: JSON.stringify(body),
    });
  }

  /** Lift a previously-set block. 404 if the row never existed. */
  unblockUser(blockedId: string): Promise<{ ok: true }> {
    return this.request(`/api/me/blocks/${encodeURIComponent(blockedId)}`, {
      method: 'DELETE',
    });
  }

  listMyBlocks(): Promise<{ blocks: MyBlockRow[] }> {
    return this.request('/api/me/blocks');
  }

  // ----- Moderation reports filed by the viewer -----

  listMyReports(): Promise<{ reports: MyReportRow[] }> {
    return this.request('/api/me/reports');
  }

  getMyPurchases(
    opts: { cursor?: string; limit?: number } = {},
  ): Promise<{ items: PurchaseRow[]; nextCursor: string | null }> {
    const params = new URLSearchParams();
    if (opts.cursor) params.set('cursor', opts.cursor);
    if (opts.limit !== undefined) params.set('limit', String(opts.limit));
    const qs = params.toString();
    return this.request(`/api/purchases/me${qs ? `?${qs}` : ''}`);
  }

  getCheckoutSessionResult(sessionId: string): Promise<CheckoutSessionResultResponse> {
    return this.request(`/api/checkout/session/${encodeURIComponent(sessionId)}/result`);
  }

  // ----- Phase 7 follow-on: prestige badges -----

  publicUserBadges(username: string): Promise<{ badges: UserBadgeRow[] }> {
    return this.request(`/api/public/users/${encodeURIComponent(username)}/badges`);
  }

  publicMythicHolder(): Promise<MythicHolderResponse> {
    return this.request('/api/public/badges/mythic');
  }

  getMyBadgeProgress(): Promise<TierProgressResponse> {
    return this.request('/api/me/badge-progress');
  }

  setEquippedBadge(tier: PrestigeTier | null): Promise<{ equipped: PrestigeTier | null }> {
    return this.request('/api/me/equipped-badge', {
      method: 'PATCH',
      body: JSON.stringify({ tier }),
    });
  }

  // ----- Phase 4 -----

  leaderboardTraders(
    opts: { period?: LeaderboardPeriod; limit?: number; offset?: number } = {},
  ): Promise<{ rows: TraderRow[] }> {
    const params = new URLSearchParams();
    if (opts.period) params.set('period', opts.period);
    if (opts.limit !== undefined) params.set('limit', String(opts.limit));
    if (opts.offset !== undefined) params.set('offset', String(opts.offset));
    const qs = params.toString();
    return this.request(`/api/leaderboards/traders${qs ? `?${qs}` : ''}`);
  }

  leaderboardCreators(
    opts: { period?: LeaderboardPeriod; limit?: number; offset?: number } = {},
  ): Promise<{ rows: CreatorRow[] }> {
    const params = new URLSearchParams();
    if (opts.period) params.set('period', opts.period);
    if (opts.limit !== undefined) params.set('limit', String(opts.limit));
    if (opts.offset !== undefined) params.set('offset', String(opts.offset));
    const qs = params.toString();
    return this.request(`/api/leaderboards/creators${qs ? `?${qs}` : ''}`);
  }

  leaderboardStocks(
    opts: {
      period?: LeaderboardPeriod;
      direction?: LeaderboardDirection;
      limit?: number;
      offset?: number;
    } = {},
  ): Promise<{ rows: StockLeaderboardRow[] }> {
    const params = new URLSearchParams();
    if (opts.period) params.set('period', opts.period);
    if (opts.direction) params.set('direction', opts.direction);
    if (opts.limit !== undefined) params.set('limit', String(opts.limit));
    if (opts.offset !== undefined) params.set('offset', String(opts.offset));
    const qs = params.toString();
    return this.request(`/api/leaderboards/stocks${qs ? `?${qs}` : ''}`);
  }

  leaderboardClans(
    opts: { sort?: 'members' | 'networth'; limit?: number; offset?: number } = {},
  ): Promise<{ rows: ClanLeaderboardRow[] }> {
    const params = new URLSearchParams();
    if (opts.sort) params.set('sort', opts.sort);
    if (opts.limit !== undefined) params.set('limit', String(opts.limit));
    if (opts.offset !== undefined) params.set('offset', String(opts.offset));
    const qs = params.toString();
    return this.request(`/api/leaderboards/clans${qs ? `?${qs}` : ''}`);
  }

  // ----- VIP Clans -----

  listClans(
    opts: { search?: string; visibility?: ClanVisibility; limit?: number; offset?: number } = {},
  ): Promise<{ clans: ClanListEntry[] }> {
    const params = new URLSearchParams();
    if (opts.search) params.set('search', opts.search);
    if (opts.visibility) params.set('visibility', opts.visibility);
    if (opts.limit !== undefined) params.set('limit', String(opts.limit));
    if (opts.offset !== undefined) params.set('offset', String(opts.offset));
    const qs = params.toString();
    return this.request(`/api/clans${qs ? `?${qs}` : ''}`);
  }

  myClan(): Promise<{ clan: ClanDTO | null; role: ClanRole | null }> {
    return this.request('/api/clans/me');
  }

  myClanInvites(): Promise<{ invites: ClanInviteDTO[] }> {
    return this.request('/api/clans/me/invites');
  }

  clansEligibility(): Promise<{ isVip: boolean }> {
    return this.request('/api/clans/eligibility');
  }

  getClan(slug: string): Promise<{
    clan: ClanDTO;
    viewer: { isMember: boolean; role: ClanRole | null; hasPendingInvite: boolean };
  }> {
    return this.request(`/api/clans/${encodeURIComponent(slug)}`);
  }

  getClanMembers(clanId: string): Promise<{ members: ClanMemberDTO[] }> {
    return this.request(`/api/clans/${encodeURIComponent(clanId)}/members`);
  }

  getClanStocks(clanId: string): Promise<{ items: DiscoveryItem[] }> {
    return this.request(`/api/clans/${encodeURIComponent(clanId)}/stocks`);
  }

  createClan(body: {
    slug: string;
    name: string;
    description?: string;
    imageUrl?: string | null;
    visibility?: ClanVisibility;
  }): Promise<{ clan: ClanDTO }> {
    return this.request('/api/clans', {
      method: 'POST',
      body: JSON.stringify(body),
    });
  }

  updateClan(
    clanId: string,
    body: {
      name?: string;
      description?: string | null;
      imageUrl?: string | null;
      visibility?: ClanVisibility;
    },
  ): Promise<{ clan: ClanDTO }> {
    return this.request(`/api/clans/${encodeURIComponent(clanId)}`, {
      method: 'PATCH',
      body: JSON.stringify(body),
    });
  }

  disbandClan(clanId: string): Promise<{
    clanId: string;
    liquidatedCents: string;
    membersAffected: number;
  }> {
    return this.request(`/api/clans/${encodeURIComponent(clanId)}`, {
      method: 'DELETE',
    });
  }

  joinClan(clanId: string): Promise<{ ok: true; role: ClanRole }> {
    return this.request(`/api/clans/${encodeURIComponent(clanId)}/join`, {
      method: 'POST',
      body: '{}',
    });
  }

  leaveClan(): Promise<{ ok: true; clanId: string; liquidatedCents: string }> {
    return this.request('/api/clans/me/leave', { method: 'POST', body: '{}' });
  }

  transferClanOwnership(clanId: string, toUserId: string): Promise<{ clan: ClanDTO }> {
    return this.request(`/api/clans/${encodeURIComponent(clanId)}/transfer`, {
      method: 'POST',
      body: JSON.stringify({ toUserId }),
    });
  }

  setClanMemberRole(
    clanId: string,
    body: { targetUserId: string; role: 'ADMIN' | 'MEMBER' },
  ): Promise<{ ok: true; member: { userId: string; role: ClanRole } }> {
    return this.request(`/api/clans/${encodeURIComponent(clanId)}/role`, {
      method: 'POST',
      body: JSON.stringify(body),
    });
  }

  kickClanMember(
    clanId: string,
    targetUserId: string,
  ): Promise<{
    ok: true;
    liquidatedCents: string;
  }> {
    return this.request(`/api/clans/${encodeURIComponent(clanId)}/kick`, {
      method: 'POST',
      body: JSON.stringify({ targetUserId }),
    });
  }

  inviteToClan(
    clanId: string,
    inviteeUserId: string,
  ): Promise<{
    invite: { id: string; clanId: string; inviteeId: string; status: string; createdAt: string };
  }> {
    return this.request(`/api/clans/${encodeURIComponent(clanId)}/invites`, {
      method: 'POST',
      body: JSON.stringify({ inviteeUserId }),
    });
  }

  respondToClanInvite(
    inviteId: string,
    accept: boolean,
  ): Promise<{ ok: true; joined: boolean; clanId: string }> {
    return this.request(`/api/clan-invites/${encodeURIComponent(inviteId)}/respond`, {
      method: 'POST',
      body: JSON.stringify({ accept }),
    });
  }

  revokeClanInvite(inviteId: string): Promise<{ ok: true }> {
    return this.request(`/api/clan-invites/${encodeURIComponent(inviteId)}`, {
      method: 'DELETE',
    });
  }

  listClanMessages(
    clanId: string,
    opts: { limit?: number; before?: string } = {},
  ): Promise<{ messages: ClanMessageDTO[]; nextCursor: string | null }> {
    const params = new URLSearchParams();
    if (opts.limit !== undefined) params.set('limit', String(opts.limit));
    if (opts.before) params.set('before', opts.before);
    const qs = params.toString();
    return this.request(`/api/clans/${encodeURIComponent(clanId)}/messages${qs ? `?${qs}` : ''}`);
  }

  postClanMessage(clanId: string, body: string): Promise<{ message: ClanMessageDTO }> {
    return this.request(`/api/clans/${encodeURIComponent(clanId)}/messages`, {
      method: 'POST',
      body: JSON.stringify({ body }),
    });
  }

  uploadPendingClanImage(dataUrl: string): Promise<{ url: string }> {
    return this.request('/api/uploads/pending-clan-image', {
      method: 'POST',
      body: JSON.stringify({ dataUrl }),
    });
  }

  // ----- Phase 5 -----

  myReferrals(): Promise<ReferralsResponse> {
    return this.request('/api/users/me/referrals');
  }

  logShare(body: {
    context: ShareContext;
    contextId: string;
    target: ShareTarget;
  }): Promise<{ ok: true }> {
    return this.request('/api/shares/log', {
      method: 'POST',
      body: JSON.stringify(body),
    });
  }

  /**
   * Request a 9:16 share video for a moment (trade win, stock
   * launch, leaderboard rank-up, etc.). The pipeline renders the
   * clip server-side and returns a URL the client can pre-load
   * into the iOS share sheet so users can drop straight into
   * TikTok / Instagram / Snapchat with zero editing.
   *
   * Returns `{ kind: 'ready', url }` when the clip is rendered,
   * `{ kind: 'pending', pollAfterSeconds }` while it's rendering,
   * and `{ kind: 'unavailable', reason }` when the pipeline isn't
   * deployed yet (callers should fall back to text-only share).
   */
  getShareVideo(opts: {
    context: ShareContext;
    contextId: string;
    /**
     * Asset aspect. `portrait` returns the 1080×1920 variant designed
     * for TikTok posts / IG Stories / Snap Stories — the file shows
     * up full-screen inside those platforms' vertical UIs instead of
     * letterboxed. Default `landscape` returns the 1200×630 OG card.
     */
    format?: 'landscape' | 'portrait';
  }): Promise<
    | {
        kind: 'ready';
        url: string;
        previewImageUrl?: string;
        pageUrl?: string | null;
      }
    | { kind: 'pending'; pollAfterSeconds: number; previewImageUrl?: string }
    | { kind: 'unavailable'; reason: string }
  > {
    const params = new URLSearchParams({
      context: opts.context,
      contextId: opts.contextId,
    });
    if (opts.format) params.set('format', opts.format);
    return this.request(`/api/shares/video?${params.toString()}`);
  }

  // ----- Pre-launch waitlist -----

  waitlistSignup(body: {
    email: string;
    referredByCode?: string;
  }): Promise<WaitlistSignupResponse> {
    return this.request('/api/waitlist/signup', {
      method: 'POST',
      body: JSON.stringify(body),
    });
  }

  waitlistStatus(code: string): Promise<WaitlistStatusResponse> {
    return this.request(`/api/waitlist/status?code=${encodeURIComponent(code)}`);
  }

  waitlistResend(email: string): Promise<{ ok: true }> {
    return this.request('/api/waitlist/resend', {
      method: 'POST',
      body: JSON.stringify({ email }),
    });
  }

  discoveryFeed(
    opts: { filter?: DiscoveryFilter; limit?: number; cursor?: string; q?: string } = {},
  ): Promise<DiscoveryFeedResponse> {
    const params = new URLSearchParams();
    if (opts.filter) params.set('filter', opts.filter);
    if (opts.limit !== undefined) params.set('limit', String(opts.limit));
    if (opts.cursor) params.set('cursor', opts.cursor);
    if (opts.q) params.set('q', opts.q);
    const qs = params.toString();
    return this.request(`/api/discovery/feed${qs ? `?${qs}` : ''}`);
  }

  // ----- Phase 6: moderation -----

  createReport(body: {
    targetType: ReportTargetType;
    targetId: string;
    reason: ReportReason;
    detail?: string | null;
  }): Promise<{ reportId: string }> {
    return this.request('/api/reports', {
      method: 'POST',
      body: JSON.stringify(body),
    });
  }

  adminListReports(opts: AdminListReportsQuery = {}): Promise<{
    reports: ReportListItem[];
    nextCursor: string | null;
  }> {
    const params = new URLSearchParams();
    if (opts.status) params.set('status', opts.status);
    if (opts.targetType) params.set('targetType', opts.targetType);
    if (opts.reason) params.set('reason', opts.reason);
    if (opts.reporterId) params.set('reporterId', opts.reporterId);
    if (opts.cursor) params.set('cursor', opts.cursor);
    if (opts.limit !== undefined) params.set('limit', String(opts.limit));
    const qs = params.toString();
    return this.request(`/api/admin/reports${qs ? `?${qs}` : ''}`);
  }

  adminResolveReport(
    reportId: string,
    body: AdminResolveReportBody,
  ): Promise<{
    report: { id: string; status: ReportStatus; reviewedAt: string | null };
    actionResult: unknown;
  }> {
    return this.request(`/api/admin/reports/${encodeURIComponent(reportId)}/resolve`, {
      method: 'POST',
      body: JSON.stringify(body),
    });
  }

  adminIssueStrike(
    userId: string,
    body: { reason: string; evidence?: string | null },
  ): Promise<AdminIssueStrikeResponse> {
    return this.request(`/api/admin/users/${encodeURIComponent(userId)}/strikes`, {
      method: 'POST',
      body: JSON.stringify(body),
    });
  }

  /**
   * Direct ban — bypasses the three-strike escalator. `days: null`
   * (or omitted) is a permanent ban; otherwise the user is banned
   * for the specified duration in days. Admin-only.
   */
  adminBanUser(
    userId: string,
    body: { reason: string; days?: number | null },
  ): Promise<{
    user: {
      id: string;
      username: string;
      isBanned: boolean;
      activeBanUntil: string | null;
    };
  }> {
    return this.request(`/api/admin/users/${encodeURIComponent(userId)}/ban`, {
      method: 'POST',
      body: JSON.stringify(body),
    });
  }

  /**
   * Lift a global ban — symmetric to `adminBanUser`. Strikes are
   * preserved (lifetime audit), only the write-gate flips off.
   * Comment bans have their own controls and aren't touched here.
   */
  adminUnbanUser(userId: string): Promise<{
    user: {
      id: string;
      username: string;
      isBanned: boolean;
      activeBanUntil: string | null;
    };
  }> {
    return this.request(`/api/admin/users/${encodeURIComponent(userId)}/unban`, {
      method: 'POST',
    });
  }

  adminAdjustBalance(
    userId: string,
    body: { amountCents: string; reason: string },
  ): Promise<{ balanceCents: string }> {
    return this.request(`/api/admin/users/${encodeURIComponent(userId)}/adjust-balance`, {
      method: 'POST',
      body: JSON.stringify(body),
    });
  }

  adminGetUserStrikes(userId: string): Promise<AdminUserStrikesResponse> {
    return this.request(`/api/admin/users/${encodeURIComponent(userId)}/strikes`);
  }

  adminForceRenameStock(
    stockId: string,
    body: { newTicker: string; newName: string; reason: string },
  ): Promise<AdminForceRenameResponse> {
    return this.request(`/api/admin/stocks/${encodeURIComponent(stockId)}/force-rename`, {
      method: 'POST',
      body: JSON.stringify(body),
    });
  }

  adminForceDeleteStock(
    stockId: string,
    body: { reason: string; settleHolders: boolean; refundCreator: boolean },
  ): Promise<AdminForceDeleteResponse> {
    return this.request(`/api/admin/stocks/${encodeURIComponent(stockId)}/force-delete`, {
      method: 'POST',
      body: JSON.stringify(body),
    });
  }

  adminGetStats(): Promise<AdminStatsPayload> {
    return this.request('/api/admin/stats');
  }

  adminGetEconomy(): Promise<AdminEconomyPayload> {
    return this.request('/api/admin/economy');
  }

  adminListStocks(
    opts: { cursor?: string; limit?: number; q?: string; includeRemoved?: boolean } = {},
  ): Promise<{ stocks: AdminStockListRow[]; nextCursor: string | null }> {
    const params = new URLSearchParams();
    if (opts.cursor) params.set('cursor', opts.cursor);
    if (opts.limit !== undefined) params.set('limit', String(opts.limit));
    if (opts.q) params.set('q', opts.q);
    if (opts.includeRemoved) params.set('includeRemoved', 'true');
    const qs = params.toString();
    return this.request(`/api/admin/stocks${qs ? `?${qs}` : ''}`);
  }

  adminGetStockDetail(stockId: string): Promise<AdminStockDetailResponse> {
    return this.request(`/api/admin/stocks/${encodeURIComponent(stockId)}/detail`);
  }

  adminListUsers(
    opts: { cursor?: string; limit?: number; q?: string } = {},
  ): Promise<{ users: AdminUserListRow[]; nextCursor: string | null }> {
    const params = new URLSearchParams();
    if (opts.cursor) params.set('cursor', opts.cursor);
    if (opts.limit !== undefined) params.set('limit', String(opts.limit));
    if (opts.q) params.set('q', opts.q);
    const qs = params.toString();
    return this.request(`/api/admin/users${qs ? `?${qs}` : ''}`);
  }

  adminGetUserDetail(userId: string): Promise<AdminUserDetailResponse> {
    return this.request(`/api/admin/users/${encodeURIComponent(userId)}/detail`);
  }

  adminSetUserRole(
    userId: string,
    body: { role: AdminRole },
  ): Promise<{
    user: { id: string; username: string; isAdmin: boolean; isWatcher: boolean };
  }> {
    return this.request(`/api/admin/users/${encodeURIComponent(userId)}/role`, {
      method: 'POST',
      body: JSON.stringify(body),
    });
  }

  adminListModLogV2(
    opts: { cursor?: string; limit?: number; action?: string; adminId?: string } = {},
  ): Promise<{ rows: ModLogRow[]; nextCursor: string | null }> {
    const params = new URLSearchParams();
    if (opts.cursor) params.set('cursor', opts.cursor);
    if (opts.limit !== undefined) params.set('limit', String(opts.limit));
    if (opts.action) params.set('action', opts.action);
    if (opts.adminId) params.set('adminId', opts.adminId);
    const qs = params.toString();
    return this.request(`/api/admin/modlog${qs ? `?${qs}` : ''}`);
  }
}

// Phase 7 type exports — kept outside the class for tree-shaking.
export type CurrencyPackTier =
  | 'PACK_099'
  | 'PACK_199'
  | 'PACK_499'
  | 'PACK_999'
  | 'PACK_1999'
  | 'PACK_4999'
  | 'PACK_9999';

export type SubscriptionStatusResponse = {
  status: 'ACTIVE' | 'PAST_DUE' | 'CANCELED' | 'INCOMPLETE' | 'INCOMPLETE_EXPIRED' | 'UNPAID';
  plan: 'VIP_MONTHLY' | 'VIP_YEARLY';
  currentPeriodEnd: string;
  cancelAtPeriodEnd: boolean;
  canceledAt: string | null;
  trialEnd: string | null;
};

export type PurchaseRow = {
  id: string;
  amountCents: number;
  currency: string;
  status: 'PENDING' | 'COMPLETED' | 'FAILED' | 'REFUNDED' | 'PARTIAL_REFUND';
  packTier: CurrencyPackTier | null;
  cashGrantedCents: string | null;
  cosmeticGranted: string | null;
  refundedAt: string | null;
  refundedAmountCents: number | null;
  createdAt: string;
};

export type CheckoutSessionResultResponse =
  | { kind: 'pending' }
  | { kind: 'unknown' }
  | {
      kind: 'pack';
      pack: {
        tier: CurrencyPackTier;
        label: string;
        // BigInt cents serialized as string — the client renders it via
        // formatDollars(BigInt(...)).
        cashGrantedCents: string;
        bonusPct: number;
        cosmeticGranted: string | null;
        amountCents: number;
      };
    }
  | {
      kind: 'vip';
      vip: {
        plan: 'VIP_MONTHLY' | 'VIP_YEARLY';
        currentPeriodEnd: string;
      };
    };

/**
 * Format a BigInt cents value as a US dollar amount: `$10,000.00`,
 * `-$1,234.50`, `$0.05`. Use across web + mobile so display stays consistent.
 *
 * `compact: true` switches to short form for large values: `$1.2M`, `$4.5K`,
 * `$2.3B`. Suitable for tickers, leaderboard rows, and other tight surfaces.
 */
export function formatDollars(
  cents: string | bigint,
  opts: { compact?: boolean; compactThreshold?: number } = {},
): string {
  const big = typeof cents === 'bigint' ? cents : BigInt(cents);
  const negative = big < 0n;
  const abs = negative ? -big : big;
  const sign = negative ? '-' : '';

  if (opts.compact) {
    // Compact mode drops cents and switches to K/M/B suffixes once
    // the value crosses `compactThreshold` (default $10k for general
    // copy; tile UIs that have to fit a value in a fixed-width card
    // pass `1_000` to start abbreviating earlier).
    //
    // Precision is dialed up to TWO decimals inside the M/B bands so
    // $1,010,000 renders as `$1.01M`, not `$1.0M` — the latter cost
    // users $10,000 of perceived precision when a balance straddled
    // the M boundary (e.g. starting $10k + $1M pack). `toFixed(2)` +
    // trailing-zero stripping (so $1.00M stays `$1M`, $1.50M stays
    // `$1.5M`) keeps clean values short while preserving accuracy.
    const threshold = opts.compactThreshold ?? 10_000;
    const wholeNum = Number(abs / 100n);
    if (wholeNum >= 1_000_000_000)
      return `${sign}$${trimZeros((wholeNum / 1_000_000_000).toFixed(2))}B`;
    if (wholeNum >= 1_000_000) return `${sign}$${trimZeros((wholeNum / 1_000_000).toFixed(2))}M`;
    if (wholeNum >= threshold) return `${sign}$${(wholeNum / 1_000).toFixed(1)}K`;
    // Below threshold, fall through to the full form so we keep precision.
  }

  const whole = abs / 100n;
  const fract = abs % 100n;
  const wholeStr = whole.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return `${sign}$${wholeStr}.${fract.toString().padStart(2, '0')}`;
}

/**
 * Drop trailing zeros from a fixed-decimal numeric string. Keeps
 * `1.01` intact but turns `1.00` → `1` and `1.50` → `1.5`, so the
 * compact formatter's two-decimal precision doesn't print noisy
 * trailing zeros on round values.
 */
function trimZeros(s: string): string {
  if (!s.includes('.')) return s;
  return s.replace(/\.?0+$/, '');
}

/**
 * Per-share price formatter with a precision ladder.
 *
 * Input unit is **centi-cents** (1 unit = $0.0001 = 1/100 of a cent), so that
 * sub-penny prices like $0.0331 render losslessly — integer cents would
 * collapse a real curve move from $0.0305 to $0.0331 into "$0.04 → $0.04"
 * and the chart looks frozen. Don't reuse `formatDollars` (cents) for prices.
 *
 * Ladder:
 *   < $1.00     (< 10_000 ccents)     → 4 decimals    `$0.0331`
 *   < $100.00   (< 1_000_000 ccents)  → 2 decimals    `$12.45`
 *   ≥ $100.00                          → integer + commas  `$1,247`
 */
export function formatPrice(centiCents: string | bigint): string {
  const big = typeof centiCents === 'bigint' ? centiCents : BigInt(centiCents);
  const negative = big < 0n;
  const abs = negative ? -big : big;
  const sign = negative ? '-' : '';

  // Bucket C: ≥ $100. Drop sub-dollar precision entirely.
  if (abs >= 1_000_000n) {
    const wholeDollars = abs / 10_000n;
    return `${sign}$${wholeDollars.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',')}`;
  }
  // Bucket B: $1.00 ≤ price < $100. Two-decimal cents form.
  if (abs >= 10_000n) {
    const cents = abs / 100n; // 100 ccents = 1 cent
    const dollars = cents / 100n;
    const fractCents = cents % 100n;
    return `${sign}$${dollars.toString()}.${fractCents.toString().padStart(2, '0')}`;
  }
  // Bucket A: < $1. Four-decimal-dollar form. ccents already in 0..9999 range.
  return `${sign}$0.${abs.toString().padStart(4, '0')}`;
}

/**
 * Percent-of-supply formatter for top-holders display. Two decimals by
 * default (`1.64%`), bumping to four for any non-zero value below 0.01% so a
 * dust holder doesn't disappear into a `0.00%` row. Threshold can't rely on
 * `.toFixed(2) === '0.00'` because JS rounds `(0.005).toFixed(2)` up to
 * `0.01` — we use an explicit `< 0.01` cutoff instead.
 */
export function formatPctOfSupply(pct: number): string {
  if (pct === 0) return '0.00%';
  if (pct > 0 && pct < 0.01) return `${pct.toFixed(4)}%`;
  return `${pct.toFixed(2)}%`;
}
