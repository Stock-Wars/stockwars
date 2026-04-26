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
  stats: { stocksCreated: number; tradesMade: number };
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
    headers.set('content-type', 'application/json');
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

  syncFromClerk(): Promise<MeResponse> {
    return this.request('/api/me/sync-from-clerk', { method: 'POST', body: '{}' });
  }

  deleteAccount(): Promise<{ ok: true }> {
    return this.request('/api/me/delete', { method: 'POST', body: '{}' });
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
