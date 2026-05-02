'use client';

import { DeleteAccountModal } from '@/components/delete-account-modal';
import { Button } from '@/components/ui/button';
import { isReverificationError, useOpenReverificationModal } from '@/lib/reverification';
import { useAuthedApi } from '@/lib/use-authed-api';
import { useClerk, useUser } from '@clerk/nextjs';
import type { NotificationPrefs } from '@stockwars/api-client';
import { useEffect, useState } from 'react';

/**
 * Phase 2.5 v2 Fix 1: settings is purely about managing an existing account.
 *
 * Three sections only: Username, Sign out, Danger zone. Plus a read-only
 * Email row when the user is signed up. The signup path lives at /sign-up
 * — settings does not host any sign-up UI.
 */
export function SettingsShell() {
  const { user, isLoaded } = useUser();
  const { signOut } = useClerk();
  const api = useAuthedApi();
  const openReverify = useOpenReverificationModal();
  const [username, setUsername] = useState('');
  const [savingUsername, setSavingUsername] = useState(false);
  const [usernameMsg, setUsernameMsg] = useState<string | null>(null);
  const [signingOut, setSigningOut] = useState(false);
  const [deleteModalOpen, setDeleteModalOpen] = useState(false);

  useEffect(() => {
    if (user?.username) setUsername(user.username);
  }, [user?.username]);

  if (!isLoaded) return <p className="container py-12 text-brand-textSecondary">Loading…</p>;
  if (!user) return <p className="container py-12 text-brand-down">Log in to access settings.</p>;

  const primaryEmail = user.primaryEmailAddress?.emailAddress ?? null;
  const isGuest = primaryEmail?.startsWith('guest_') ?? true;

  /**
   * Phase 2.6 Fix 2 (kept): inline reverification handling. Calls
   * `user.update`, catches the reverification error, pops the shared modal,
   * retries once.
   */
  async function saveUsername() {
    if (!user) return;
    setSavingUsername(true);
    setUsernameMsg(null);
    try {
      await user.update({ username });
      await api.syncFromClerk();
      setUsernameMsg('Saved.');
    } catch (err) {
      if (isReverificationError(err)) {
        const verified = await openReverify();
        if (verified) {
          try {
            await user.update({ username });
            await api.syncFromClerk();
            setUsernameMsg('Saved.');
            return;
          } catch (retryErr) {
            setUsernameMsg(humanClerkError(retryErr) ?? 'Could not save.');
            return;
          } finally {
            setSavingUsername(false);
          }
        }
        setUsernameMsg('Verification cancelled. Username unchanged.');
        return;
      }
      setUsernameMsg(humanClerkError(err) ?? 'Could not save.');
    } finally {
      setSavingUsername(false);
    }
  }

  async function handleSignOut() {
    setSigningOut(true);
    try {
      await signOut();
      window.location.href = '/';
    } catch (err) {
      console.error(err);
      setSigningOut(false);
    }
  }

  // Phase 2.5.4 Fix 3: native confirm() removed. The DeleteAccountModal
  // owns the typed-confirmation gate and the api.deleteAccount + signOut
  // sequence — settings just opens it.

  return (
    <main className="container max-w-xl py-12">
      <h1 className="mb-8 font-display text-4xl font-bold text-brand-textPrimary">Settings</h1>

      <section className="mb-8 rounded-2xl border border-border bg-brand-surface p-6">
        <h2 className="mb-4 font-display text-lg text-brand-textPrimary">Username</h2>
        <input
          value={username}
          onChange={(e) => setUsername(e.target.value)}
          className="mb-3 w-full rounded-md border border-border bg-brand-surfaceElev px-3 py-2 font-mono text-sm text-brand-textPrimary focus:outline-none focus:ring-2 focus:ring-ring"
        />
        <div className="flex items-center gap-3">
          <Button onClick={saveUsername} disabled={savingUsername}>
            {savingUsername ? 'Saving…' : 'Save username'}
          </Button>
          {usernameMsg ? (
            <span className="font-mono text-xs text-brand-textSecondary">{usernameMsg}</span>
          ) : null}
        </div>
      </section>

      {!isGuest && primaryEmail ? (
        <section className="mb-8 rounded-2xl border border-border bg-brand-surface p-6">
          <h2 className="mb-2 font-display text-lg text-brand-textPrimary">Email</h2>
          <div className="font-mono text-sm text-brand-textPrimary">{primaryEmail}</div>
          <p className="mt-2 text-xs text-brand-textSecondary">
            {/* TODO Phase 2.6+: in-app change-email + change-password flows.
                For now users can manage these via Clerk's user-portal links. */}
            Need to change your email or password? Coming soon.
          </p>
        </section>
      ) : null}

      <NotificationsSection />

      {!isGuest ? <EmailDigestSection /> : null}

      <section className="mb-8 rounded-2xl border border-border bg-brand-surface p-6">
        <h2 className="mb-2 font-display text-lg text-brand-textPrimary">Sign out</h2>
        <p className="mb-4 font-body text-sm text-brand-textSecondary">
          Sign out on this device. Your account stays — log back in any time.
        </p>
        <Button variant="outline" onClick={handleSignOut} disabled={signingOut}>
          {signingOut ? 'Signing out…' : 'Sign out'}
        </Button>
      </section>

      <section className="rounded-2xl border border-border bg-brand-surface p-6">
        <h2 className="mb-2 font-display text-lg text-brand-textPrimary">Danger zone</h2>
        <p className="mb-4 font-body text-sm text-brand-textSecondary">
          Delete your account. Your trades remain in the historical record but the account is
          permanently disabled.
        </p>
        <Button variant="destructive" onClick={() => setDeleteModalOpen(true)}>
          Delete my account
        </Button>
      </section>

      <DeleteAccountModal open={deleteModalOpen} onClose={() => setDeleteModalOpen(false)} />
    </main>
  );
}

function humanClerkError(err: unknown): string | null {
  if (err && typeof err === 'object' && 'errors' in err) {
    const errs = (err as { errors?: Array<{ message?: string }> }).errors;
    const first = errs?.[0]?.message;
    if (first) return first;
  }
  if (err instanceof Error) return err.message;
  return null;
}

type NotificationKey = keyof Omit<NotificationPrefs, 'notificationsEnabled'>;

const NOTIFICATION_ROWS: Array<{ key: NotificationKey; label: string; description: string }> = [
  {
    key: 'notifyCommentsOnHeldStock',
    label: 'Comments on your stocks',
    description: 'When someone posts on a stock you hold shares in.',
  },
  {
    key: 'notifyRepliesToYourComment',
    label: 'Replies to your comments',
    description: 'When someone replies to a comment you wrote.',
  },
  {
    key: 'notifyReactionsOnYourComment',
    label: 'Reactions on your comments',
    description: 'Pump, send, rekt — debounced so a viral comment doesn’t spam.',
  },
  {
    key: 'notifyBuysOfYourStock',
    label: 'Buys of your stock',
    description: 'When someone buys a stock you created.',
  },
  {
    key: 'notifySellsOfYourStock',
    label: 'Sells of your stock',
    description: 'When someone sells a stock you created.',
  },
  {
    key: 'notifyLeaderboardAppearances',
    label: 'Leaderboard appearances',
    description:
      'When you or one of your stocks lands in the top 10 of any leaderboard. Once per board per week.',
  },
  {
    key: 'notifyLikesOnYourStock',
    label: 'Likes on your stocks',
    description: 'When someone likes a stock you created. Debounced so a viral stock doesn’t spam.',
  },
];

/**
 * In-app notification preferences. Master `notificationsEnabled`
 * mutes everything; per-kind toggles persist underneath so flipping
 * master back on restores granular state. Reads/writes via
 * /api/users/me/notification-prefs. Optimistic flips with rollback
 * on failure.
 */
function NotificationsSection() {
  const api = useAuthedApi();
  const [prefs, setPrefs] = useState<NotificationPrefs | null>(null);
  const [pending, setPending] = useState<keyof NotificationPrefs | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Disclosure state: per-kind toggles default collapsed. The
  // master switch always shows; "Customize" expands the granular
  // rows. Auto-collapses when the master is turned off (the rows
  // are inert in that state, so showing them is just clutter).
  const [expanded, setExpanded] = useState(false);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const got = await api.getNotificationPrefs();
        if (!cancelled) setPrefs(got);
      } catch {
        if (!cancelled) setError('Could not load notification settings.');
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [api]);

  async function patch(field: keyof NotificationPrefs, next: boolean) {
    if (!prefs || pending) return;
    const prev = prefs;
    setPrefs({ ...prefs, [field]: next });
    setPending(field);
    setError(null);
    try {
      const updated = await api.patchNotificationPrefs({ [field]: next });
      setPrefs(updated);
    } catch {
      setPrefs(prev);
      setError('Could not update preference. Try again.');
    } finally {
      setPending(null);
    }
  }

  const masterOn = prefs?.notificationsEnabled ?? true;
  // Per-kind rows are only meaningful when master is on. If the
  // user flips master off, also collapse the disclosure so the
  // section visually compacts to "just the master switch".
  const showRows = masterOn && expanded;

  return (
    <section className="mb-8 rounded-2xl border border-border bg-brand-surface p-6">
      <div className="mb-2 flex items-start justify-between gap-4">
        <h2 className="font-display text-lg text-brand-textPrimary">Notifications</h2>
        <ToggleSwitch
          on={masterOn}
          disabled={prefs === null || pending !== null}
          onChange={(next) => {
            patch('notificationsEnabled', next);
            // Collapse on master-off so the dimmed-but-visible rows
            // don't linger as a confusing inert state.
            if (!next) setExpanded(false);
          }}
          ariaLabel="Toggle all notifications"
        />
      </div>
      <p className="mb-4 font-body text-sm text-brand-textSecondary">
        In-app bell notifications. Flip the switch to mute everything.
      </p>

      {masterOn ? (
        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          aria-expanded={expanded}
          className="mb-3 inline-flex items-center gap-2 font-mono text-[11px] uppercase tracking-wider text-brand-textSecondary hover:text-brand-textPrimary"
        >
          {expanded ? '▾' : '▸'} Customize per-type
        </button>
      ) : null}

      {showRows ? (
        <ul className="space-y-3">
          {NOTIFICATION_ROWS.map((row) => {
            const value = prefs?.[row.key] ?? true;
            return (
              <li
                key={row.key}
                className="flex items-start justify-between gap-4 rounded-xl border border-border px-4 py-3"
              >
                <div>
                  <div className="font-body text-sm text-brand-textPrimary">{row.label}</div>
                  <div className="font-body text-xs text-brand-textSecondary">
                    {row.description}
                  </div>
                </div>
                <ToggleSwitch
                  on={value}
                  disabled={prefs === null || pending !== null}
                  onChange={(next) => patch(row.key, next)}
                  ariaLabel={`Toggle ${row.label}`}
                />
              </li>
            );
          })}
        </ul>
      ) : null}

      {error ? <p className="mt-3 text-xs text-brand-down">{error}</p> : null}
    </section>
  );
}

function ToggleSwitch({
  on,
  disabled,
  onChange,
  ariaLabel,
}: {
  on: boolean;
  disabled: boolean;
  onChange: (next: boolean) => void;
  ariaLabel: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={ariaLabel}
      disabled={disabled}
      onClick={() => onChange(!on)}
      className={`relative mt-0.5 inline-flex h-6 w-11 flex-shrink-0 items-center rounded-full transition-colors disabled:cursor-not-allowed disabled:opacity-60 ${
        on ? 'bg-brand-lime' : 'bg-brand-surfaceElev border border-border'
      }`}
    >
      <span
        className={`inline-block h-4 w-4 transform rounded-full transition-transform ${
          on ? 'translate-x-6 bg-brand-midnight' : 'translate-x-1 bg-brand-textSecondary'
        }`}
      />
    </button>
  );
}

/**
 * Email digest toggle. Reads + writes via /api/users/me/email-digest.
 * Optimistic flip on click; rollback on error. The underlying daily
 * digest job (apps/api/src/jobs/email-digest.ts) honors this flag.
 */
function EmailDigestSection() {
  const api = useAuthedApi();
  const [enabled, setEnabled] = useState<boolean | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const me = await api.me();
        // The /api/me payload doesn't yet expose emailDigestEnabled —
        // default to true (the server-side default for new users) and
        // let the toggle drive subsequent state. Future MeUser
        // expansion can pre-seed from the server.
        if (!cancelled) setEnabled(!!me.user);
      } catch {
        if (!cancelled) setEnabled(true);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [api]);

  const toggle = async () => {
    if (enabled === null || pending) return;
    const next = !enabled;
    setPending(true);
    setError(null);
    setEnabled(next);
    try {
      const res = await api.setEmailDigestEnabled(next);
      setEnabled(res.emailDigestEnabled);
    } catch {
      setEnabled(!next);
      setError('Could not update preference. Try again.');
    } finally {
      setPending(false);
    }
  };

  return (
    <section className="mb-8 rounded-2xl border border-border bg-brand-surface p-6">
      <h2 className="mb-2 font-display text-lg text-brand-textPrimary">Email digest</h2>
      <p className="mb-4 font-body text-sm text-brand-textSecondary">
        Email me a daily digest of activity on Stock Wars I care about.
      </p>
      <div className="flex items-center gap-3">
        <button
          type="button"
          onClick={toggle}
          disabled={enabled === null || pending}
          aria-pressed={enabled ?? false}
          className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors disabled:opacity-50 ${
            enabled ? 'bg-brand-lime' : 'bg-brand-surfaceElev border border-border'
          }`}
        >
          <span
            className={`inline-block h-4 w-4 transform rounded-full transition-transform ${
              enabled ? 'translate-x-6 bg-brand-midnight' : 'translate-x-1 bg-brand-textSecondary'
            }`}
          />
        </button>
        <span className="font-mono text-xs text-brand-textSecondary">
          {enabled === null ? 'Loading…' : enabled ? 'On' : 'Off'}
        </span>
      </div>
      {error ? <p className="mt-2 text-xs text-brand-down">{error}</p> : null}
    </section>
  );
}
