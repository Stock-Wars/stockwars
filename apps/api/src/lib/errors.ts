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

export class CreatorCapExceededError extends Error {
  readonly code = 'CREATOR_CAP_EXCEEDED';
  constructor(
    readonly attemptedShares: bigint,
    readonly maxShares: bigint,
  ) {
    super(`Creator hold cap exceeded: would hold ${attemptedShares}/${maxShares}`);
  }
}

export class DailyExtractionExceededError extends Error {
  readonly code = 'DAILY_EXTRACTION_EXCEEDED';
  constructor(
    readonly soldTodayCents: bigint,
    readonly attemptedCents: bigint,
    readonly capCents: bigint,
  ) {
    super(
      `Daily extraction cap exceeded: sold ${soldTodayCents} + ${attemptedCents} > ${capCents}`,
    );
  }
}
