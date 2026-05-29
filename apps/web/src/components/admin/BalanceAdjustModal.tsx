'use client';

import { AdminModal } from '@/components/admin/AdminModal';
import { Button } from '@/components/ui/button';
import { useAuthedApi } from '@/lib/use-authed-api';
import { useState } from 'react';

/**
 * Adjust a user's balance up or down. The form takes a dollar amount
 * (signed) for ergonomics, then the submit step converts to BigInt
 * cents as a string before hitting the API. The route always logs
 * the action via ModLog + ADMIN_ADJUSTMENT Transaction; the UI
 * surfaces a "this is logged" warning to discourage casual misuse.
 */
export function BalanceAdjustModal({
  userId,
  username,
  open,
  onClose,
  onAdjusted,
}: {
  userId: string;
  username: string;
  open: boolean;
  onClose: () => void;
  onAdjusted: (newBalanceCents: string) => void;
}): JSX.Element {
  const api = useAuthedApi();
  const [amount, setAmount] = useState('');
  const [reason, setReason] = useState('');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const cents = dollarsToCents(amount);

  const submit = async () => {
    if (cents === null) {
      setError('Amount must be a number with up to 2 decimal places. Negative is allowed.');
      return;
    }
    if (cents === 0n) {
      setError('Amount must be non-zero.');
      return;
    }
    setError(null);
    setPending(true);
    try {
      const res = await api.adminAdjustBalance(userId, {
        amountCents: cents.toString(),
        reason: reason.trim(),
      });
      onAdjusted(res.balanceCents);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to adjust balance.');
    } finally {
      setPending(false);
    }
  };

  return (
    <AdminModal open={open} onClose={onClose} title={`Adjust balance · @${username}`}>
      <div className="space-y-4">
        <p className="rounded-md border border-brand-down/40 bg-brand-down/10 p-2 font-mono text-xs text-brand-down">
          This action is logged. Other admins will see it in the modlog.
        </p>

        <label className="block">
          <span className="font-mono text-[10px] uppercase tracking-wider text-brand-textSecondary">
            Amount (dollars, signed — e.g. 250 or -100.50)
          </span>
          <input
            type="text"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            placeholder="250"
            className="mt-1 block w-full rounded-md border border-border bg-brand-surface p-2 font-mono text-sm text-brand-textPrimary"
          />
        </label>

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

        {error ? <p className="font-mono text-xs text-brand-down">{error}</p> : null}

        <div className="flex justify-end gap-2">
          <Button type="button" variant="outline" onClick={onClose} disabled={pending}>
            Cancel
          </Button>
          <Button
            type="button"
            onClick={submit}
            disabled={pending || cents === null || cents === 0n || reason.trim().length === 0}
          >
            {pending ? 'Adjusting…' : 'Apply adjustment'}
          </Button>
        </div>
      </div>
    </AdminModal>
  );
}

/**
 * Convert a user-typed dollar string ("250", "-100.50", "0.05") to a
 * signed BigInt of cents. Returns null on parse failure.
 */
function dollarsToCents(input: string): bigint | null {
  const trimmed = input.trim();
  if (trimmed === '' || trimmed === '-' || trimmed === '+') return null;
  const match = /^(-?)(\d+)(?:\.(\d{1,2}))?$/.exec(trimmed);
  if (!match) return null;
  const [, sign, whole, frac = ''] = match;
  const padded = (frac ?? '').padEnd(2, '0').slice(0, 2);
  const cents = BigInt(whole ?? '0') * 100n + BigInt(padded);
  return sign === '-' ? -cents : cents;
}
