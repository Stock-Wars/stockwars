/**
 * "Known accounts" registry — every account that has signed in on
 * this browser, tracked locally so the `/switch-account` page can
 * surface a quick-pick list without relying on Clerk's paid
 * multi-session feature. Only one Clerk session is active at a time;
 * tapping an entry signs the current user out and lands on /log-in
 * with the email pre-filled, so the user still has to enter the
 * password (which is the explicit constraint — we are NOT pooling
 * sessions, we are just remembering identities).
 *
 * Storage shape is intentionally minimal — username + email +
 * avatar URL + a timestamp for sort order. Anything else can be
 * re-fetched from /api/me once the user is signed back in.
 */

const STORAGE_KEY = 'stockwars:known-accounts';
const MAX_ACCOUNTS = 8;

export type KnownAccount = {
  /** Postgres User id — stable across sessions, used as the de-dupe key. */
  userId: string;
  username: string;
  email: string | null;
  profileImageUrl: string | null;
  /** ms-since-epoch of the most recent successful session for this account. */
  lastSignedInAt: number;
};

function safeParse(raw: string | null): KnownAccount[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (entry): entry is KnownAccount =>
        typeof entry === 'object' &&
        entry !== null &&
        typeof entry.userId === 'string' &&
        typeof entry.username === 'string',
    );
  } catch {
    return [];
  }
}

export function getKnownAccounts(): KnownAccount[] {
  if (typeof window === 'undefined') return [];
  return safeParse(window.localStorage.getItem(STORAGE_KEY)).sort(
    (a, b) => b.lastSignedInAt - a.lastSignedInAt,
  );
}

export function rememberAccount(account: Omit<KnownAccount, 'lastSignedInAt'>): void {
  if (typeof window === 'undefined') return;
  const now = Date.now();
  const existing = safeParse(window.localStorage.getItem(STORAGE_KEY)).filter(
    (entry) => entry.userId !== account.userId,
  );
  // Newest first, capped — we don't want this list to grow unbounded
  // on a kiosk-style shared browser.
  const next = [{ ...account, lastSignedInAt: now }, ...existing].slice(0, MAX_ACCOUNTS);
  window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
}

export function forgetAccount(userId: string): void {
  if (typeof window === 'undefined') return;
  const next = safeParse(window.localStorage.getItem(STORAGE_KEY)).filter(
    (entry) => entry.userId !== userId,
  );
  window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
}
