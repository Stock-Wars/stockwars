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
