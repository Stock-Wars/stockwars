'use client';

import { Button } from '@/components/ui/button';
import { TRANSITIONS } from '@/lib/motion';
import { useAuthedApi } from '@/lib/use-authed-api';
import { formatDollars } from '@stockwars/api-client';
import { AnimatePresence, motion } from 'framer-motion';
import { X } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';

type ClaimPromptModalProps = {
  open: boolean;
  onClose: () => void;
  balanceCents: string;
  username: string;
};

export function ClaimPromptModal({ open, onClose, balanceCents, username }: ClaimPromptModalProps) {
  const api = useAuthedApi();
  const [dismissing, setDismissing] = useState(false);

  async function handleDismiss() {
    setDismissing(true);
    try {
      await api.dismissClaimPrompt();
    } finally {
      setDismissing(false);
      onClose();
    }
  }

  return (
    <AnimatePresence>
      {open ? (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={TRANSITIONS.modal}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.96, y: 8 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 8 }}
            transition={TRANSITIONS.modal}
            className="w-full max-w-md rounded-2xl border border-border bg-brand-surfaceElev p-6 shadow-2xl"
          >
            <div className="mb-4 flex items-start justify-between">
              <h2 className="font-display text-2xl font-bold text-brand-textPrimary">
                Save your progress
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
              You came back, {username}! Sign up to keep your portfolio safe across devices.
            </p>
            <div className="mb-6 rounded-xl border border-border bg-brand-surface p-4 font-mono text-sm">
              <div className="text-brand-textSecondary">Your balance</div>
              <div className="mt-1 font-mono text-2xl text-brand-lime">
                {formatDollars(balanceCents)}
              </div>
            </div>
            <p className="mb-6 font-body text-xs text-brand-textSecondary">
              Guest accounts are deleted after 90 days of inactivity.
            </p>
            <div className="flex flex-col gap-2">
              {/* Routes to /sign-up, which uses Clerk's hosted form
              wrapped in GuestAwareClerkShell. The shell sets the
              signed pending-merge cookie before sign-out so the
              guest's balance + trades + holdings auto-merge onto
              the new account post-signup. */}
              <Link href="/sign-up" onClick={onClose}>
                <Button className="w-full font-display">Sign up</Button>
              </Link>
              <Button
                variant="ghost"
                className="w-full font-display text-brand-textSecondary"
                onClick={handleDismiss}
                disabled={dismissing}
              >
                Maybe later
              </Button>
            </div>
          </motion.div>
        </motion.div>
      ) : null}
    </AnimatePresence>
  );
}
