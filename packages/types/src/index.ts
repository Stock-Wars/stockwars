import { z } from 'zod';

// BigInt cents — accept bigint or numeric strings (JSON-safe).
export const BigIntCents = z.union([
  z.bigint(),
  z
    .string()
    .regex(/^-?\d+$/, 'Expected integer string')
    .transform((v) => BigInt(v)),
]);

export const StockStatusSchema = z.enum(['ACTIVE', 'UNDER_REVIEW', 'REMOVED', 'FROZEN', 'LISTED']);
export type StockStatus = z.infer<typeof StockStatusSchema>;

export const TradeTypeSchema = z.enum(['BUY', 'SELL']);
export type TradeType = z.infer<typeof TradeTypeSchema>;

export const TransactionReasonSchema = z.enum([
  'STRIPE_PURCHASE',
  'SIGNUP_BONUS',
  'DAILY_BONUS',
  'REFERRAL_BONUS',
  'TRADE_BUY',
  'TRADE_SELL',
  'STOCK_CREATION_FEE',
  'PLATFORM_FEE',
  'GIFT_SENT',
  'GIFT_RECEIVED',
  'REFUND',
  'ADMIN_ADJUSTMENT',
]);
export type TransactionReason = z.infer<typeof TransactionReasonSchema>;

export const UserSchema = z.object({
  id: z.string(),
  clerkId: z.string().nullable(),
  username: z.string(),
  email: z.string().email().nullable(),
  cashBalance: BigIntCents,
  isAdmin: z.boolean(),
  isBanned: z.boolean(),
  banReason: z.string().nullable(),
  strikes: z.number().int(),
  hasPurchasedStarterPack: z.boolean(),
  referralCode: z.string(),
  referredByUserId: z.string().nullable(),
  referralCount: z.number().int(),
  lastDailyClaimAt: z.date().nullable(),
  streakDays: z.number().int(),
  createdAt: z.date(),
  accountClaimedAt: z.date().nullable(),
  firstSessionAt: z.date().nullable(),
  lastSessionAt: z.date().nullable(),
  claimPromptDismissedCount: z.number().int(),
  claimPromptLastShownAt: z.date().nullable(),
  cosmeticUnlockedAt: z.date().nullable(),
  engagementMilestones: z.record(z.string(), z.string()),
});
export type User = z.infer<typeof UserSchema>;

export const EngagementKindSchema = z.enum([
  'first_daily_claim',
  'first_trade',
  'first_stock_created',
  'first_leaderboard_appearance',
]);
export type EngagementKind = z.infer<typeof EngagementKindSchema>;

// Sanitized "me" payload returned by /api/me — strips clerkId and other internal fields.
export const MeUserSchema = z.object({
  id: z.string(),
  username: z.string(),
  email: z.string().email().nullable(),
  cashBalance: BigIntCents,
  isAdmin: z.boolean(),
  // Phase 6 follow-up: read-only admin role. Surfaced so the web app
  // can hide write affordances for watchers (server already 403s).
  isWatcher: z.boolean(),
  hasPurchasedStarterPack: z.boolean(),
  referralCode: z.string(),
  referralCount: z.number().int(),
  lastDailyClaimAt: z.date().nullable(),
  streakDays: z.number().int(),
  createdAt: z.date(),
  accountClaimedAt: z.date().nullable(),
  cosmeticUnlockedAt: z.date().nullable(),
  // Phase 6 follow-up: ban state surfaced so the web app can render
  // the BanOverlay. The auth middleware lets /api/me through even for
  // banned users so the client has a way to learn what's going on.
  isBanned: z.boolean(),
  banReason: z.string().nullable(),
  activeBanUntil: z.date().nullable(),
  // Phase 6.6: comment-only ban window. Same overlay-gate semantics
  // as activeBanUntil — when set in the future, the user is locked
  // out of every page until it expires (was previously a silent
  // throw on /api/comments only).
  commentBannedUntil: z.date().nullable(),
  // Phase 7: VIP entitlement + cosmetics. `isVip` is server-derived
  // from the active Subscription row at request time, so the client
  // never needs to sync the underlying sub state to know whether to
  // unlock the customization UI. The other fields are persisted user
  // state (validated against the curated palette server-side).
  isVip: z.boolean(),
  vipUsernameColor: z.string().nullable(),
  vipUsernameGlow: z.boolean(),
  vipBadgeIds: z.array(z.string()),
  // VIP-uploaded avatar image URL (Vercel Blob). When set, the
  // avatar circle renders this image instead of the lime-tinted
  // initial. Survives a cancellation — same persistence rationale
  // as the rest of the cosmetic fields.
  profileImageUrl: z.string().nullable(),
  // Phase 7 follow-on: live prestige tiers (Mythic only when not
  // revoked). The user's full collection — drives the showcase on
  // /profile.
  prestigeBadges: z.array(z.enum(['BRONZE', 'SILVER', 'GOLD', 'PLATINUM', 'MYTHIC'])),
  // The tier the user explicitly equipped (nullable). When null,
  // the client falls back to highest live tier via `effectiveBadge`.
  equippedBadge: z.enum(['BRONZE', 'SILVER', 'GOLD', 'PLATINUM', 'MYTHIC']).nullable(),
  // Server-derived: equipped if owned, else highest live tier. The
  // single tier the client renders next to the username on every
  // cross-user surface.
  effectiveBadge: z.enum(['BRONZE', 'SILVER', 'GOLD', 'PLATINUM', 'MYTHIC']).nullable(),
});
export type MeUser = z.infer<typeof MeUserSchema>;

export const StockSchema = z.object({
  id: z.string(),
  ticker: z
    .string()
    .min(1)
    .max(10)
    .regex(/^[A-Z0-9]+$/, 'Ticker must be uppercase alphanumeric'),
  displayName: z.string(),
  description: z.string().nullable(),
  creatorId: z.string(),
  cashIn: BigIntCents,
  sharesOut: BigIntCents,
  // High-water mark of cashIn — ATH price is derived from this on read.
  maxCashInCents: BigIntCents,
  volume24hCents: BigIntCents,
  holderCount: z.number().int(),
  status: StockStatusSchema,
  moderationFlag: z.string().nullable(),
  createdAt: z.date(),
  lastTradedAt: z.date(),
  listedAt: z.date().nullable(),
});
export type Stock = z.infer<typeof StockSchema>;

export const HoldingSchema = z.object({
  id: z.string(),
  userId: z.string(),
  stockId: z.string(),
  shares: BigIntCents,
  // Cumulative cash spent on currently-held shares (excludes fees). Avg cost
  // derives at display time as totalCashSpentCents / shares.
  totalCashSpentCents: BigIntCents,
  createdAt: z.date(),
  updatedAt: z.date(),
});
export type Holding = z.infer<typeof HoldingSchema>;

export const TradeSchema = z.object({
  id: z.string(),
  userId: z.string(),
  stockId: z.string(),
  type: TradeTypeSchema,
  shares: BigIntCents,
  pricePerShareCents: BigIntCents,
  totalCents: BigIntCents,
  feeCents: BigIntCents,
  createdAt: z.date(),
});
export type Trade = z.infer<typeof TradeSchema>;

// Request payloads
export const CreateStockInput = z.object({
  ticker: z
    .string()
    .min(1)
    .max(10)
    .regex(/^[A-Z0-9]+$/, 'Ticker must be uppercase alphanumeric'),
  displayName: z.string().min(1).max(64),
  description: z.string().max(280).optional(),
});
export type CreateStockInput = z.infer<typeof CreateStockInput>;

export const TradeInput = z.object({
  stockId: z.string(),
  type: TradeTypeSchema,
  shares: z
    .union([z.bigint(), z.string().regex(/^\d+$/)])
    .transform((v) => (typeof v === 'bigint' ? v : BigInt(v))),
});
export type TradeInput = z.infer<typeof TradeInput>;

// Phase 4: leaderboard archive categories. Live boards never use
// this enum (live = always-current, computed); it's the
// classification key on `WeeklyLeaderboardSnapshot`.
export const LeaderboardCategorySchema = z.enum([
  'TOP_TRADERS_WEEKLY',
  'TOP_CREATORS_WEEKLY',
  'TOP_STOCKS_WEEKLY',
]);
export type LeaderboardCategory = z.infer<typeof LeaderboardCategorySchema>;

export const LeaderboardPeriodSchema = z.enum(['all_time', 'weekly']);
export type LeaderboardPeriod = z.infer<typeof LeaderboardPeriodSchema>;

export const DiscoveryFilterSchema = z.enum([
  'trending',
  'top_gainers_24h',
  'top_losers_24h',
  'most_expensive',
  'newly_listed',
  'listed',
]);
export type DiscoveryFilter = z.infer<typeof DiscoveryFilterSchema>;
