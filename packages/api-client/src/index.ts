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

export type MeResponse = {
  user: {
    id: string;
    username: string;
    email: string | null;
    cashBalance: string;
    isAdmin: boolean;
    hasPurchasedStarterPack: boolean;
    referralCode: string;
    referralCount: number;
    lastDailyClaimAt: string | null;
    streakDays: number;
    createdAt: string;
    accountClaimedAt: string | null;
    cosmeticUnlockedAt: string | null;
  };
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
  creator: { id: string; username: string } | null;
  topHolders: Array<{
    userId: string;
    username: string;
    shares: string;
    pctOfSupply: number;
    isCreator: boolean;
  }>;
  concentrationWarning: boolean;
  recentTrades: Array<TradeDTO & { username: string }>;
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
  user: { id: string; username: string };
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
  | 'REFERRAL_PAID';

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
};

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
};

export type StockLeaderboardRow = {
  rank: number;
  stockId: string;
  ticker: string;
  displayName: string;
  /** Total weekly cash traded — surfaced as row context regardless of period. */
  volumeCents: string;
  /** Centi-cents — feed straight into formatPrice for sub-penny precision. */
  currentPriceCentiCents: string;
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

export type ShareContext = 'stock' | 'profile' | 'trade_win' | 'leaderboard';
export type ShareTarget =
  | 'native'
  | 'imessage'
  | 'discord'
  | 'twitter'
  | 'tiktok'
  | 'snapchat'
  | 'whatsapp'
  | 'telegram'
  | 'reddit'
  | 'copy';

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

  publicUserStocks(username: string): Promise<PublicUserStocksResponse> {
    return this.request(`/api/public/users/${encodeURIComponent(username)}/stocks`);
  }

  publicUserTrades(username: string): Promise<PublicUserTradesResponse> {
    return this.request(`/api/public/users/${encodeURIComponent(username)}/trades`);
  }

  publicStock(ticker: string): Promise<PublicStock> {
    return this.request(`/api/public/stocks/${encodeURIComponent(ticker)}`);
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
  }): Promise<CreateStockResponse> {
    return this.request('/api/stocks', {
      method: 'POST',
      body: JSON.stringify(body),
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
    opts: { cursor?: string; limit?: number } = {},
  ): Promise<{ rows: ModCommentRow[]; nextCursor: string | null }> {
    const params = new URLSearchParams();
    if (opts.cursor) params.set('cursor', opts.cursor);
    if (opts.limit !== undefined) params.set('limit', String(opts.limit));
    const qs = params.toString();
    return this.request(`/api/admin/comments${qs ? `?${qs}` : ''}`);
  }

  adminListModLog(opts: { limit?: number } = {}): Promise<{ rows: ModLogRow[] }> {
    const params = new URLSearchParams();
    if (opts.limit !== undefined) params.set('limit', String(opts.limit));
    const qs = params.toString();
    return this.request(`/api/admin/mod-log${qs ? `?${qs}` : ''}`);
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
}

/**
 * Format a BigInt cents value as a US dollar amount: `$10,000.00`,
 * `-$1,234.50`, `$0.05`. Use across web + mobile so display stays consistent.
 *
 * `compact: true` switches to short form for large values: `$1.2M`, `$4.5K`,
 * `$2.3B`. Suitable for tickers, leaderboard rows, and other tight surfaces.
 */
export function formatDollars(cents: string | bigint, opts: { compact?: boolean } = {}): string {
  const big = typeof cents === 'bigint' ? cents : BigInt(cents);
  const negative = big < 0n;
  const abs = negative ? -big : big;
  const sign = negative ? '-' : '';

  if (opts.compact) {
    // Drop cents entirely in compact mode. Threshold: only abbreviate at $10k+.
    const wholeNum = Number(abs / 100n);
    if (wholeNum >= 1_000_000_000) return `${sign}$${(wholeNum / 1_000_000_000).toFixed(1)}B`;
    if (wholeNum >= 1_000_000) return `${sign}$${(wholeNum / 1_000_000).toFixed(1)}M`;
    if (wholeNum >= 10_000) return `${sign}$${(wholeNum / 1_000).toFixed(1)}K`;
    // Below $10k, fall through to the full form so we keep precision.
  }

  const whole = abs / 100n;
  const fract = abs % 100n;
  const wholeStr = whole.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return `${sign}$${wholeStr}.${fract.toString().padStart(2, '0')}`;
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
