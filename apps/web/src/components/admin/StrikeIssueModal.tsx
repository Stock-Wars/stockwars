'use client';

import { AdminModal } from '@/components/admin/AdminModal';
import { Button } from '@/components/ui/button';
import { useAuthedApi } from '@/lib/use-authed-api';
import type { AdminIssueStrikeResponse } from '@stockwars/api-client';
import { useState } from 'react';

/**
 * Issue a strike against a user. Level is computed server-side based
 * on existing active strikes — caller doesn't pick it. The "what
 * happens" preview text spells out the consequence so admins don't
 * have to remember the policy mid-flow.
 */
export function StrikeIssueModal({
  userId,
  username,
  currentActiveStrikes,
  open,
  onClose,
  onIssued,
}: {
  userId: string;
  username: string;
  currentActiveStrikes: number;
  open: boolean;
  onClose: () => void;
  onIssued: (result: AdminIssueStrikeResponse) => void;
}): JSX.Element {
  const api = useAuthedApi();
  const [reason, setReason] = useState('');
  const [evidence, setEvidence] = useState('');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const nextLevel = Math.min(3, currentActiveStrikes + 1);
  const consequence = LEVEL_CONSEQUENCES[nextLevel];

  const submit = async () => {
    setError(null);
    setPending(true);
    try {
      const res = await api.adminIssueStrike(userId, {
        reason: reason.trim(),
        evidence: evidence.trim() || null,
      });
      onIssued(res);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to issue strike.');
    } finally {
      setPending(false);
    }
  };

  return (
    <AdminModal open={open} onClose={onClose} title={`Issue strike → @${username}`}>
      <div className="space-y-4">
        <div className="rounded-md border border-brand-gold/40 bg-brand-gold/10 p-3">
          <div className="font-mono text-[10px] uppercase tracking-wider text-brand-gold">
            Level {nextLevel}
          </div>
          <div className="mt-1 font-body text-sm text-brand-textPrimary">{consequence}</div>
          <div className="mt-1 font-mono text-[10px] uppercase tracking-wider text-brand-textSecondary">
            (Currently {currentActiveStrikes} active strike{currentActiveStrikes === 1 ? '' : 's'})
          </div>
        </div>

        <label className="block">
          <span className="font-mono text-[10px] uppercase tracking-wider text-brand-textSecondary">
            Reason (required, ≤ 500)
          </span>
          <textarea
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            maxLength={500}
            rows={3}
            className="mt-1 block w-full rounded-md border border-border bg-brand-surface p-2 font-body text-sm text-brand-textPrimary"
          />
        </label>

        <label className="block">
          <span className="font-mono text-[10px] uppercase tracking-wider text-brand-textSecondary">
            Evidence (optional, ≤ 500)
          </span>
          <input
            type="text"
            value={evidence}
            onChange={(e) => setEvidence(e.target.value)}
            maxLength={500}
            className="mt-1 block w-full rounded-md border border-border bg-brand-surface p-2 font-body text-sm text-brand-textPrimary"
            placeholder="comment id, screenshot URL, etc."
          />
        </label>

        {error ? <p className="font-mono text-xs text-brand-down">{error}</p> : null}

        <div className="flex justify-end gap-2">
          <Button type="button" variant="outline" onClick={onClose} disabled={pending}>
            Cancel
          </Button>
          <Button type="button" onClick={submit} disabled={pending || reason.trim().length === 0}>
            {pending ? 'Issuing…' : 'Issue strike'}
          </Button>
        </div>
      </div>
    </AdminModal>
  );
}

const LEVEL_CONSEQUENCES: Record<number, string> = {
  1: 'Warning. No ban. Notification + email sent.',
  2: '7-day ban from posting/trading. Reads still work.',
  3: 'Permanent account ban. Auth middleware will 403 every request.',
};
