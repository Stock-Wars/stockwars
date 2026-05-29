// Typed errors thrown by service-layer code so route handlers can map
// them to HTTP status codes without leaking internals.

export class UserNotFoundError extends Error {
  readonly code = 'USER_NOT_FOUND';
  constructor(userId: string) {
    super(`User not found: ${userId}`);
  }
}

export class UserBannedError extends Error {
  readonly code = 'USER_BANNED';
  constructor(
    userId: string,
    readonly reason: string | null,
  ) {
    super(`User banned: ${userId}${reason ? ` (${reason})` : ''}`);
  }
}

export class InsufficientBalanceError extends Error {
  readonly code = 'INSUFFICIENT_BALANCE';
  constructor(
    readonly currentCents: bigint,
    readonly requestedCents: bigint,
  ) {
    super(`Insufficient balance: have ${currentCents}, need ${requestedCents}`);
  }
}

export class AlreadyClaimedError extends Error {
  readonly code = 'ALREADY_CLAIMED';
  constructor(readonly nextClaimAt: Date) {
    super(`Already claimed; next claim available at ${nextClaimAt.toISOString()}`);
  }
}

export class CooldownActiveError extends Error {
  readonly code = 'COOLDOWN_ACTIVE';
  constructor(readonly retryAfterMs: number) {
    super(`Cooldown active; retry in ${retryAfterMs}ms`);
  }
}

export class MonthlyLimitReachedError extends Error {
  readonly code = 'MONTHLY_LIMIT_REACHED';
  constructor(
    readonly count: number,
    readonly limit: number,
  ) {
    super(`Monthly stock-creation limit reached: ${count}/${limit}`);
  }
}

export class TickerTakenError extends Error {
  readonly code = 'TICKER_TAKEN';
  constructor(readonly ticker: string) {
    super(`Ticker already in use: ${ticker}`);
  }
}

// Case-insensitive duplicate detection on Stock.displayName. Distinct from
// TickerTakenError — the ticker uniqueness has a DB-level unique index;
// displayName uniqueness is enforced only at the service layer (no index
// would protect against case variants without a generated column).
export class StockNameTakenError extends Error {
  readonly code = 'STOCK_NAME_TAKEN';
  constructor(readonly displayName: string) {
    super(`Stock name already in use: ${displayName}`);
  }
}

// Case-insensitive duplicate detection on Clan.name. The slug already has
// a DB-level unique index; name uniqueness is service-layer.
export class ClanNameTakenError extends Error {
  readonly code = 'CLAN_NAME_TAKEN';
  readonly clanName: string;
  constructor(clanName: string) {
    super(`Clan name already in use: ${clanName}`);
    this.clanName = clanName;
  }
}

export class ProfanityRejectedError extends Error {
  readonly code = 'PROFANITY_REJECTED';
  constructor(readonly field: 'ticker' | 'displayName' | 'description') {
    super(`Field rejected by profanity filter: ${field}`);
  }
}

export class StockNotFoundError extends Error {
  readonly code = 'STOCK_NOT_FOUND';
  constructor(readonly stockId: string) {
    super(`Stock not found: ${stockId}`);
  }
}

export class StockNotTradableError extends Error {
  readonly code = 'STOCK_NOT_TRADABLE';
  constructor(readonly status: string) {
    super(`Stock not tradable in status: ${status}`);
  }
}

export class MinTradeError extends Error {
  readonly code = 'MIN_TRADE_BELOW';
  constructor(
    readonly attemptedCents: bigint,
    readonly minCents: bigint,
  ) {
    super(`Trade below minimum: ${attemptedCents} < ${minCents}`);
  }
}

export class InsufficientHoldingError extends Error {
  readonly code = 'INSUFFICIENT_HOLDING';
  constructor(
    readonly currentShares: bigint,
    readonly requestedShares: bigint,
  ) {
    super(`Insufficient holding: have ${currentShares}, need ${requestedShares}`);
  }
}

/**
 * Sell-by-cash where the user's full position can't generate the requested
 * dollar amount at the current curve. Distinct from InsufficientHolding —
 * the user has shares, just not enough to convert into the asked dollars.
 * `maxSellableCents` is the post-fee net the user could realistically
 * extract by selling EVERY share they hold, so the client can offer a
 * "Sell max instead" affordance.
 */
export class InsufficientSellableValueError extends Error {
  readonly code = 'INSUFFICIENT_SELLABLE_VALUE';
  constructor(
    readonly maxSellableCents: bigint,
    readonly requestedCents: bigint,
  ) {
    super(`Insufficient sellable value: max ${maxSellableCents}, requested ${requestedCents}`);
  }
}

// Phase 7: monetization errors.
export class StripeNotConfiguredError extends Error {
  readonly code = 'STRIPE_NOT_CONFIGURED';
  constructor() {
    super('Stripe is not configured (STRIPE_SECRET_KEY missing)');
  }
}

export class StripePriceNotConfiguredError extends Error {
  readonly code = 'STRIPE_PRICE_NOT_CONFIGURED';
  constructor(readonly envVar: string) {
    super(`Stripe price id missing: ${envVar}`);
  }
}

export class AlreadySubscribedError extends Error {
  readonly code = 'ALREADY_SUBSCRIBED';
  constructor(readonly subscriptionId: string) {
    super(`User already has an active subscription: ${subscriptionId}`);
  }
}

export class NoActiveSubscriptionError extends Error {
  readonly code = 'NO_ACTIVE_SUBSCRIPTION';
  constructor() {
    super('No active subscription found for user');
  }
}

// Phase 7 VIP gate. Thrown by stock/cosmetic mutators when a non-VIP
// caller tries to set VIP-only fields. The route layer maps to 403 +
// the specific feature name so the client can show "upgrade to VIP" in
// context.
export class VipRequiredError extends Error {
  readonly code = 'VIP_REQUIRED';
  constructor(readonly feature: string) {
    super(`VIP required for: ${feature}`);
  }
}

// Phase 7. Thrown when a VIP request supplies a value outside the
// curated palette (vip-cosmetics.ts). Distinct from VipRequiredError
// — the user IS VIP, but the value they passed is bogus.
export class InvalidVipBrandingError extends Error {
  readonly code = 'INVALID_VIP_BRANDING';
  constructor(readonly field: string) {
    super(`Invalid VIP branding value for: ${field}`);
  }
}

// VIP Clans. Thrown by the clans service for the discrete failure
// modes the route layer needs to map to distinct HTTP codes.

export class ClanNotFoundError extends Error {
  readonly code = 'CLAN_NOT_FOUND';
  constructor(readonly clanRef: string) {
    super(`Clan not found: ${clanRef}`);
  }
}

export class ClanSlugTakenError extends Error {
  readonly code = 'CLAN_SLUG_TAKEN';
  constructor(readonly slug: string) {
    super(`Clan slug already in use: ${slug}`);
  }
}

export class ClanInvalidSlugError extends Error {
  readonly code = 'CLAN_INVALID_SLUG';
  constructor(readonly reason: string) {
    super(`Invalid clan slug: ${reason}`);
  }
}

export class AlreadyInClanError extends Error {
  readonly code = 'ALREADY_IN_CLAN';
  constructor(readonly clanId: string) {
    super(`User already belongs to clan: ${clanId}`);
  }
}

export class NotInClanError extends Error {
  readonly code = 'NOT_IN_CLAN';
  constructor() {
    super('User does not belong to any clan');
  }
}

export class NotClanMemberError extends Error {
  readonly code = 'NOT_CLAN_MEMBER';
  constructor(
    readonly clanId: string,
    readonly userId: string,
  ) {
    super(`User ${userId} is not a member of clan ${clanId}`);
  }
}

// Authorization gate distinct from membership: caller is in the clan
// but does not have the required role for the action (e.g. tried to
// invite/edit without OWNER/ADMIN, or tried to disband without OWNER).
export class ClanRoleRequiredError extends Error {
  readonly code = 'CLAN_ROLE_REQUIRED';
  constructor(readonly required: 'OWNER' | 'ADMIN_OR_OWNER') {
    super(`Insufficient clan role; ${required} required`);
  }
}

export class ClanInviteOnlyError extends Error {
  readonly code = 'CLAN_INVITE_ONLY';
  constructor(readonly clanId: string) {
    super(`Clan ${clanId} is invite-only`);
  }
}

export class ClanInviteNotFoundError extends Error {
  readonly code = 'CLAN_INVITE_NOT_FOUND';
  constructor(readonly inviteId: string) {
    super(`Clan invite not found or already resolved: ${inviteId}`);
  }
}

export class ClanInviteAlreadyPendingError extends Error {
  readonly code = 'CLAN_INVITE_ALREADY_PENDING';
  constructor() {
    super('Invitee already has a pending invite to this clan');
  }
}

export class OwnerCannotLeaveError extends Error {
  readonly code = 'OWNER_CANNOT_LEAVE';
  constructor() {
    super('Clan owner must transfer ownership or disband before leaving');
  }
}

export class ClanDisbandedError extends Error {
  readonly code = 'CLAN_DISBANDED';
  constructor(readonly clanId: string) {
    super(`Clan has been disbanded: ${clanId}`);
  }
}
