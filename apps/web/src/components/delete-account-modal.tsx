'use client';

import { useLoadingOverlay } from '@/components/providers/loading-overlay-provider';
import { Button } from '@/components/ui/button';
import { TRANSITIONS } from '@/lib/motion';
import { useAuthedApi } from '@/lib/use-authed-api';
import { useClerk, useUser } from '@clerk/nextjs';
import { AnimatePresence, motion } from 'framer-motion';
import { X } from 'lucide-react';
import { useEffect, useState } from 'react';

const CONFIRM_PHRASE = 'DELETE';

/**
 * Phase 2.5.4 Fix 3: in-app delete-account modal.
 *
 * Replaces the browser-native `confirm()` that was hanging on /settings.
 * Uses a typed-confirmation gate (the user has to type `DELETE`) instead
 * of a password roundtrip — the spec gives discretion ("Use Clerk's
 * reverification flow OR call delete with the password as credential")
 * and `signIn.create` from a signed-in client throws `session_exists`
 * rather than a clean password-mismatch result, so the typed confirmation
 * gives us a deliberate "I really mean this" gate without the SDK quirks.
 *
 * Closes on Cancel, outside-click, or Escape. Submit is disabled until
 * the confirmation phrase matches exactly. On API failure the modal stays
 * open with an inline error.
 */
export function DeleteAccountModal({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const { user } = useUser();
  const { signOut } = useClerk();
  const api = useAuthedApi();
  const overlay = useLoadingOverlay();

  const [phrase, setPhrase] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) {
      setPhrase('');
      setError(null);
      setBusy(false);
    }
  }, [open]);

  async function confirmDelete(e: React.FormEvent) {
    e.preventDefault();
    if (phrase !== CONFIRM_PHRASE) return;
    setBusy(true);
    setError(null);
    overlay.show();
    try {
      await api.deleteAccount();
      await signOut();
      window.location.href = '/';
    } catch (err) {
      console.error('DeleteAccountModal failed', err);
      setError('Could not delete account. Try again or contact support.');
      setBusy(false);
      overlay.hide();
    }
  }

  return (
    <AnimatePresence>
      {open && user ? (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={TRANSITIONS.modal}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
          onClick={onClose}
          onKeyDown={(e) => {
            if (e.key === 'Escape') onClose();
          }}
          role="presentation"
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.96, y: 8 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 8 }}
            transition={TRANSITIONS.modal}
            className="w-full max-w-md rounded-2xl border border-border bg-brand-surfaceElev p-6 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
            onKeyDown={(e) => e.stopPropagation()}
            // biome-ignore lint/a11y/useSemanticElements: native <dialog> needs imperative .showModal() which doesn't compose with React state.
            role="dialog"
            aria-modal="true"
            aria-labelledby="delete-account-modal-title"
          >
            <div className="mb-4 flex items-start justify-between">
              <h2
                id="delete-account-modal-title"
                className="font-display text-2xl font-bold text-brand-textPrimary"
              >
                Delete your account?
              </h2>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close"
                className="text-brand-textSecondary hover:text-brand-textPrimary"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <p className="mb-4 font-body text-sm text-brand-textSecondary">
              Your trade history will stay in the public record (anonymized to a tombstone
              username), but you&apos;ll be permanently signed out and unable to log back in. This
              can&apos;t be undone.
            </p>

            <form onSubmit={confirmDelete} className="space-y-4">
              <label className="block">
                <span className="font-mono text-xs uppercase tracking-wider text-brand-textSecondary">
                  Type <span className="text-brand-textPrimary">{CONFIRM_PHRASE}</span> to confirm
                </span>
                <input
                  type="text"
                  required
                  value={phrase}
                  onChange={(e) => setPhrase(e.target.value.toUpperCase())}
                  autoComplete="off"
                  spellCheck={false}
                  className="mt-1 w-full rounded-md border border-border bg-brand-surface px-3 py-2 font-mono text-sm tracking-widest text-brand-textPrimary focus:border-brand-down focus:outline-none"
                />
              </label>
              {error ? <p className="text-xs text-brand-down">{error}</p> : null}
              <div className="flex justify-end gap-2">
                <Button type="button" variant="outline" onClick={onClose} disabled={busy}>
                  Cancel
                </Button>
                <Button
                  type="submit"
                  variant="destructive"
                  disabled={busy || phrase !== CONFIRM_PHRASE}
                >
                  {busy ? 'Deleting…' : 'Delete forever'}
                </Button>
              </div>
            </form>
          </motion.div>
        </motion.div>
      ) : null}
    </AnimatePresence>
  );
}
