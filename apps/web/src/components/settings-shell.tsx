'use client';

import { Button } from '@/components/ui/button';
import { useAuthedApi } from '@/lib/use-authed-api';
import { SignInButton, useClerk, useUser } from '@clerk/nextjs';
import { useEffect, useState } from 'react';

export function SettingsShell() {
  const { user, isLoaded } = useUser();
  const { signOut } = useClerk();
  const api = useAuthedApi();
  const [username, setUsername] = useState('');
  const [savingUsername, setSavingUsername] = useState(false);
  const [usernameMsg, setUsernameMsg] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    if (user?.username) setUsername(user.username);
  }, [user?.username]);

  // After Clerk's modal flow finishes adding an email, re-sync the Postgres
  // row so accountClaimedAt flips. No webhook required.
  useEffect(() => {
    if (!user) return;
    const email = user.primaryEmailAddress?.emailAddress;
    if (email && !email.startsWith('guest_')) {
      api.syncFromClerk().catch((err) => console.error('sync-from-clerk failed', err));
    }
  }, [api, user, user?.primaryEmailAddress?.emailAddress]);

  if (!isLoaded) return <p className="container py-12 text-brand-textSecondary">Loading…</p>;
  if (!user) return <p className="container py-12 text-brand-down">Sign in to access settings.</p>;

  const isGuest = user.primaryEmailAddress?.emailAddress?.startsWith('guest_') ?? true;

  async function saveUsername() {
    if (!user) return;
    setSavingUsername(true);
    setUsernameMsg(null);
    try {
      await user.update({ username });
      // Mirror the username change into Postgres immediately.
      await api.syncFromClerk();
      setUsernameMsg('Saved.');
    } catch (err) {
      setUsernameMsg(err instanceof Error ? err.message : 'Could not save.');
    } finally {
      setSavingUsername(false);
    }
  }

  async function deleteAccount() {
    if (
      !confirm(
        'Permanently delete your account? Your trade history will be retained but you will be signed out and unable to sign back in.',
      )
    )
      return;
    setDeleting(true);
    try {
      // API marks our row banned then deletes from Clerk — no webhook race.
      await api.deleteAccount();
      await signOut();
      window.location.href = '/';
    } catch (err) {
      console.error(err);
      setDeleting(false);
    }
  }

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

      <section className="mb-8 rounded-2xl border border-border bg-brand-surface p-6">
        <h2 className="mb-2 font-display text-lg text-brand-textPrimary">
          {isGuest ? 'Claim your account' : 'Email'}
        </h2>
        {isGuest ? (
          <>
            <p className="mb-4 font-body text-sm text-brand-textSecondary">
              Add an email and password to keep your portfolio safe across devices.
            </p>
            <SignInButton mode="modal">
              <Button>Add email</Button>
            </SignInButton>
          </>
        ) : (
          <p className="font-mono text-sm text-brand-textPrimary">
            {user.primaryEmailAddress?.emailAddress}
          </p>
        )}
      </section>

      <section className="rounded-2xl border border-border bg-brand-surface p-6">
        <h2 className="mb-2 font-display text-lg text-brand-textPrimary">Danger zone</h2>
        <p className="mb-4 font-body text-sm text-brand-textSecondary">
          Delete your account. Your trades remain in the historical record but the account is
          permanently disabled.
        </p>
        <Button variant="destructive" onClick={deleteAccount} disabled={deleting}>
          {deleting ? 'Deleting…' : 'Delete my account'}
        </Button>
      </section>
    </main>
  );
}
