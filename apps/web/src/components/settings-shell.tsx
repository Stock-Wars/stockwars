'use client';

import { SettingsBillingSection } from '@/components/billing/SettingsBillingSection';
import { VipCustomizationHub } from '@/components/cosmetics/VipCustomizationHub';
import { DeleteAccountModal } from '@/components/delete-account-modal';
import { OrbitLoaderInline, OrbitLoaderMini } from '@/components/orbit-loader';
import { useLoadingOverlay } from '@/components/providers/loading-overlay-provider';
import { Button } from '@/components/ui/button';
import { isReverificationError, useOpenReverificationModal } from '@/lib/reverification';
import { useAuthedApi } from '@/lib/use-authed-api';
import { useClerk, useUser } from '@clerk/nextjs';
import type { NotificationPrefs } from '@stockwars/api-client';
import { Eye, EyeOff } from 'lucide-react';
import Link from 'next/link';
import posthog from 'posthog-js';
import { useEffect, useState } from 'react';

/**
 * Settings is purely about managing an existing account. Sections:
 * Account (username / email / password), VIP customization, Notifications,
 * Email digest, Billing, Sign out, Danger zone. The signup path lives at
 * /sign-up — settings does not host any sign-up UI, but it does point
 * guests at /sign-up when they tap email/password.
 */
export function SettingsShell() {
  const { user, isLoaded } = useUser();
  const { signOut } = useClerk();
  const overlay = useLoadingOverlay();
  const [signingOut, setSigningOut] = useState(false);
  const [deleteModalOpen, setDeleteModalOpen] = useState(false);

  if (!isLoaded)
    return (
      <main className="container py-12">
        <OrbitLoaderInline />
      </main>
    );
  if (!user) return <p className="container py-12 text-brand-down">Log in to access settings.</p>;

  const primaryEmail = user.primaryEmailAddress?.emailAddress ?? null;
  const isGuest = primaryEmail?.startsWith('guest_') ?? true;

  async function handleSignOut() {
    await signOutAndRedirect('/');
  }

  async function signOutAndRedirect(target: string) {
    setSigningOut(true);
    overlay.show();
    try {
      // Phase 6.5: capture the signout event BEFORE we drop the
      // identity, otherwise the `$user_id` on the event resolves to
      // anonymous. `reset()` clears the cookie so the next session
      // starts fresh under a new anonymous distinct_id.
      try {
        posthog.capture('signout');
        posthog.reset();
      } catch {
        // posthog may not be initialized in dev without a key — ignore.
      }
      await signOut();
      window.location.href = target;
    } catch (err) {
      console.error(err);
      setSigningOut(false);
      overlay.hide();
    }
  }

  // Phase 2.5.4 Fix 3: native confirm() removed. The DeleteAccountModal
  // owns the typed-confirmation gate and the api.deleteAccount + signOut
  // sequence — settings just opens it.

  return (
    <main className="container max-w-xl py-12">
      <h1 className="mb-8 font-display text-4xl font-bold text-brand-textPrimary">Settings</h1>

      <AccountSection isGuest={isGuest} primaryEmail={primaryEmail} />

      {/* VIP customization sits high so the upgrade surface isn't
          buried below billing + notifications. Locked-state for
          non-VIPs opens the upgrade modal on click; active VIPs see
          the full upload + per-stock edit hub. */}
      <VipCustomizationHub />

      <NotificationsSection />

      {!isGuest ? <EmailDigestSection /> : null}

      <SettingsBillingSection />

      <section className="mb-8 rounded-2xl border border-border bg-brand-surface p-6">
        <h2 className="mb-2 font-display text-lg text-brand-textPrimary">Switch account</h2>
        <p className="mb-4 font-body text-sm text-brand-textSecondary">
          Hop into another account you've used on this device, or add a new one.
        </p>
        <Link href="/switch-account">
          <Button variant="outline">Switch account</Button>
        </Link>
      </section>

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

/**
 * Account section: groups identity-related settings into one card with
 * collapsible rows for username, email, and password. For guests, the
 * email/password rows route to /sign-up (CLAUDE.md: settings never hosts
 * sign-up UI). For claimed accounts, all three are editable inline; each
 * Clerk mutation is wrapped with reverification so step-up flows work.
 */
function AccountSection({
  isGuest,
  primaryEmail,
}: {
  isGuest: boolean;
  primaryEmail: string | null;
}) {
  type Row = 'username' | 'email' | 'password' | null;
  const [open, setOpen] = useState<Row>(null);
  const { user } = useUser();

  if (!user) return null;

  const hasPassword = user.passwordEnabled;
  const displayedEmail = isGuest ? null : primaryEmail;

  return (
    <section className="mb-8 rounded-2xl border border-border bg-brand-surface">
      <header className="border-b border-border px-6 py-4">
        <h2 className="font-display text-lg text-brand-textPrimary">Account</h2>
        <p className="font-body text-xs text-brand-textSecondary">Username, email, and password.</p>
      </header>

      <AccountRow
        label="Username"
        value={user.username ?? '—'}
        actionLabel={open === 'username' ? 'Close' : 'Change'}
        onAction={() => setOpen(open === 'username' ? null : 'username')}
      >
        {open === 'username' ? <UsernameForm onDone={() => setOpen(null)} /> : null}
      </AccountRow>

      <AccountRow
        label="Email"
        value={displayedEmail ?? 'No email on file'}
        actionLabel={isGuest ? 'Add email' : open === 'email' ? 'Close' : 'Change'}
        onAction={() => {
          if (isGuest) {
            window.location.href = '/sign-up';
            return;
          }
          setOpen(open === 'email' ? null : 'email');
        }}
      >
        {!isGuest && open === 'email' ? <EmailForm onDone={() => setOpen(null)} /> : null}
      </AccountRow>

      <AccountRow
        label="Password"
        value={hasPassword ? '••••••••' : 'Not set'}
        actionLabel={
          isGuest ? 'Add password' : open === 'password' ? 'Close' : hasPassword ? 'Change' : 'Set'
        }
        onAction={() => {
          if (isGuest) {
            window.location.href = '/sign-up';
            return;
          }
          setOpen(open === 'password' ? null : 'password');
        }}
        last
      >
        {!isGuest && open === 'password' ? (
          <PasswordForm hasPassword={hasPassword} onDone={() => setOpen(null)} />
        ) : null}
      </AccountRow>
    </section>
  );
}

function AccountRow({
  label,
  value,
  actionLabel,
  onAction,
  children,
  last,
}: {
  label: string;
  value: string;
  actionLabel: string;
  onAction: () => void;
  children?: React.ReactNode;
  last?: boolean;
}) {
  return (
    <div className={last ? 'px-6 py-4' : 'border-b border-border px-6 py-4'}>
      <div className="flex items-center justify-between gap-4">
        <div className="min-w-0 flex-1">
          <div className="font-body text-xs uppercase tracking-wider text-brand-textSecondary">
            {label}
          </div>
          <div className="truncate font-mono text-sm text-brand-textPrimary">{value}</div>
        </div>
        <Button variant="outline" size="sm" onClick={onAction}>
          {actionLabel}
        </Button>
      </div>
      {children ? <div className="mt-4">{children}</div> : null}
    </div>
  );
}

/**
 * Inline username editor. Wraps `user.update` with reverification — when
 * Clerk demands step-up, the shared modal pops and the mutation retries
 * once on success.
 */
function UsernameForm({ onDone }: { onDone: () => void }) {
  const { user } = useUser();
  const api = useAuthedApi();
  const openReverify = useOpenReverificationModal();
  const [username, setUsername] = useState(user?.username ?? '');
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  async function save() {
    if (!user) return;
    setSaving(true);
    setMsg(null);
    const attempt = async () => {
      await user.update({ username });
      await api.syncFromClerk();
    };
    try {
      await attempt();
      setMsg('Saved.');
      onDone();
    } catch (err) {
      if (isReverificationError(err) && (await openReverify())) {
        try {
          await attempt();
          setMsg('Saved.');
          onDone();
          return;
        } catch (retryErr) {
          setMsg(humanClerkError(retryErr) ?? 'Could not save.');
          return;
        } finally {
          setSaving(false);
        }
      }
      setMsg(humanClerkError(err) ?? 'Could not save.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div>
      <input
        value={username}
        onChange={(e) => setUsername(e.target.value)}
        className="mb-3 w-full rounded-md border border-border bg-brand-surfaceElev px-3 py-2 font-mono text-sm text-brand-textPrimary focus:outline-none focus:ring-2 focus:ring-ring"
      />
      <div className="flex items-center gap-3">
        <Button onClick={save} disabled={saving} size="sm">
          {saving ? 'Saving…' : 'Save'}
        </Button>
        {msg ? <span className="font-mono text-xs text-brand-textSecondary">{msg}</span> : null}
      </div>
    </div>
  );
}

/**
 * Inline email change. Two-step: (1) create the new email + send a code,
 * (2) verify the code, then promote it to primary and delete the old one.
 * Each Clerk mutation is wrapped with reverification.
 */
function EmailForm({ onDone }: { onDone: () => void }) {
  const { user } = useUser();
  const api = useAuthedApi();
  const openReverify = useOpenReverificationModal();
  const [stage, setStage] = useState<'enter' | 'verify'>('enter');
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [pendingId, setPendingId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  async function withReverify<T>(fn: () => Promise<T>): Promise<T> {
    try {
      return await fn();
    } catch (err) {
      if (isReverificationError(err) && (await openReverify())) return fn();
      throw err;
    }
  }

  async function sendCode() {
    if (!user || !email) return;
    setBusy(true);
    setMsg(null);
    try {
      const created = await withReverify(() => user.createEmailAddress({ email }));
      await withReverify(() => created.prepareVerification({ strategy: 'email_code' }));
      setPendingId(created.id);
      setStage('verify');
      setMsg('Code sent. Check your inbox.');
    } catch (err) {
      setMsg(humanClerkError(err) ?? 'Could not send code.');
    } finally {
      setBusy(false);
    }
  }

  async function verifyAndPromote() {
    if (!user || !pendingId || !code) return;
    setBusy(true);
    setMsg(null);
    try {
      const target = user.emailAddresses.find((e) => e.id === pendingId);
      if (!target) throw new Error('Pending email not found on user.');
      await withReverify(() => target.attemptVerification({ code }));
      await withReverify(() => user.update({ primaryEmailAddressId: pendingId }));
      // Best-effort cleanup of the previous primary so the user doesn't
      // accumulate stale email rows in Clerk.
      const stale = user.emailAddresses.filter(
        (e) => e.id !== pendingId && e.emailAddress.startsWith('guest_') === false,
      );
      for (const old of stale) {
        try {
          await withReverify(() => old.destroy());
        } catch {
          // non-fatal — primary is already the new email
        }
      }
      await api.syncFromClerk();
      setMsg('Email updated.');
      onDone();
    } catch (err) {
      setMsg(humanClerkError(err) ?? 'Could not verify code.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div>
      {stage === 'enter' ? (
        <>
          <label
            className="mb-1 block font-body text-xs text-brand-textSecondary"
            htmlFor="new-email"
          >
            New email
          </label>
          <input
            id="new-email"
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="you@example.com"
            className="mb-3 w-full rounded-md border border-border bg-brand-surfaceElev px-3 py-2 font-mono text-sm text-brand-textPrimary focus:outline-none focus:ring-2 focus:ring-ring"
          />
          <Button onClick={sendCode} disabled={busy || !email} size="sm">
            {busy ? 'Sending…' : 'Send verification code'}
          </Button>
        </>
      ) : (
        <>
          <label
            className="mb-1 block font-body text-xs text-brand-textSecondary"
            htmlFor="email-code"
          >
            Verification code
          </label>
          <input
            id="email-code"
            inputMode="numeric"
            autoComplete="one-time-code"
            value={code}
            onChange={(e) => setCode(e.target.value)}
            placeholder="123456"
            className="mb-3 w-full rounded-md border border-border bg-brand-surfaceElev px-3 py-2 font-mono text-sm text-brand-textPrimary focus:outline-none focus:ring-2 focus:ring-ring"
          />
          <div className="flex items-center gap-3">
            <Button onClick={verifyAndPromote} disabled={busy || !code} size="sm">
              {busy ? 'Verifying…' : 'Verify & save'}
            </Button>
            <button
              type="button"
              onClick={() => {
                setStage('enter');
                setCode('');
                setPendingId(null);
              }}
              className="font-mono text-xs text-brand-textSecondary hover:text-brand-textPrimary"
            >
              Use a different email
            </button>
          </div>
        </>
      )}
      {msg ? <p className="mt-3 font-mono text-xs text-brand-textSecondary">{msg}</p> : null}
    </div>
  );
}

/**
 * Inline password change. Clerk's `updatePassword` requires the current
 * password when one already exists; when the user has none yet (some
 * social-only accounts), the `currentPassword` field is omitted. Wrapped
 * with reverification, same pattern as the other mutations here.
 */
function PasswordForm({
  hasPassword,
  onDone,
}: {
  hasPassword: boolean;
  onDone: () => void;
}) {
  const { user } = useUser();
  const openReverify = useOpenReverificationModal();
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [confirm, setConfirm] = useState('');
  const [signOutOthers, setSignOutOthers] = useState(true);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  async function save() {
    if (!user) return;
    if (next.length < 8) {
      setMsg('Password must be at least 8 characters.');
      return;
    }
    if (next !== confirm) {
      setMsg('Passwords do not match.');
      return;
    }
    setBusy(true);
    setMsg(null);
    const payload: Parameters<typeof user.updatePassword>[0] = {
      newPassword: next,
      signOutOfOtherSessions: signOutOthers,
    };
    if (hasPassword) payload.currentPassword = current;
    const attempt = () => user.updatePassword(payload);
    try {
      await attempt();
      setMsg('Password updated.');
      onDone();
    } catch (err) {
      if (isReverificationError(err) && (await openReverify())) {
        try {
          await attempt();
          setMsg('Password updated.');
          onDone();
          return;
        } catch (retryErr) {
          setMsg(humanClerkError(retryErr) ?? 'Could not update password.');
          return;
        } finally {
          setBusy(false);
        }
      }
      setMsg(humanClerkError(err) ?? 'Could not update password.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-3">
      {hasPassword ? (
        <PasswordInput
          id="pw-current"
          label="Current password"
          autoComplete="current-password"
          value={current}
          onChange={setCurrent}
        />
      ) : null}
      <PasswordInput
        id="pw-new"
        label="New password"
        autoComplete="new-password"
        value={next}
        onChange={setNext}
      />
      <PasswordInput
        id="pw-confirm"
        label="Confirm new password"
        autoComplete="new-password"
        value={confirm}
        onChange={setConfirm}
      />
      <label className="flex items-center gap-2 font-body text-xs text-brand-textSecondary">
        <input
          type="checkbox"
          checked={signOutOthers}
          onChange={(e) => setSignOutOthers(e.target.checked)}
          className="h-4 w-4 rounded border-border bg-brand-surfaceElev"
        />
        Sign out other devices
      </label>
      <div className="flex items-center gap-3">
        <Button onClick={save} disabled={busy} size="sm">
          {busy ? 'Saving…' : hasPassword ? 'Update password' : 'Set password'}
        </Button>
        {msg ? <span className="font-mono text-xs text-brand-textSecondary">{msg}</span> : null}
      </div>
    </div>
  );
}

/**
 * Password input with an inline show/hide eye toggle. Renders an
 * actual `type="password"` field by default so browser password
 * managers + Clerk's autofill detection keep working — toggling to
 * `type="text"` only when the user explicitly asks to see it.
 */
function PasswordInput({
  id,
  label,
  value,
  onChange,
  autoComplete,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (next: string) => void;
  autoComplete: 'current-password' | 'new-password';
}) {
  const [reveal, setReveal] = useState(false);
  return (
    <div>
      <label className="mb-1 block font-body text-xs text-brand-textSecondary" htmlFor={id}>
        {label}
      </label>
      <div className="relative">
        <input
          id={id}
          type={reveal ? 'text' : 'password'}
          autoComplete={autoComplete}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          className="w-full rounded-md border border-border bg-brand-surfaceElev px-3 py-2 pr-10 font-mono text-sm text-brand-textPrimary focus:outline-none focus:ring-2 focus:ring-ring"
        />
        <button
          type="button"
          onClick={() => setReveal((v) => !v)}
          aria-label={reveal ? 'Hide password' : 'Show password'}
          aria-pressed={reveal}
          className="absolute inset-y-0 right-0 flex w-10 items-center justify-center text-brand-textSecondary hover:text-brand-textPrimary"
        >
          {reveal ? <EyeOff size={16} aria-hidden /> : <Eye size={16} aria-hidden />}
        </button>
      </div>
    </div>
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
          {enabled === null ? <OrbitLoaderMini /> : enabled ? 'On' : 'Off'}
        </span>
      </div>
      {error ? <p className="mt-2 text-xs text-brand-down">{error}</p> : null}
    </section>
  );
}
