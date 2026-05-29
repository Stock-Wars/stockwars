'use client';

import { AdminModal } from '@/components/admin/AdminModal';
import { Button } from '@/components/ui/button';
import { useAuthedApi } from '@/lib/use-authed-api';
import type { AdminForceDeleteResponse } from '@stockwars/api-client';
import { useState } from 'react';

/**
 * Force-delete a stock with explicit holder-settlement and creator-
 * refund toggles. Defaults match the policy: settle holders at
 * current price (not their fault) but DON'T refund the creator's
 * fee (the fee is the punishment surface).
 */
export function ForceDeleteStockModal({
  stockId,
  ticker,
  open,
  onClose,
  onDeleted,
}: {
  stockId: string;
  ticker: string;
  open: boolean;
  onClose: () => void;
  onDeleted: (result: AdminForceDeleteResponse) => void;
}): JSX.Element {
  const api = useAuthedApi();
  const [reason, setReason] = useState('');
  const [settleHolders, setSettleHolders] = useState(true);
  const [refundCreator, setRefundCreator] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async () => {
    setError(null);
    setPending(true);
    try {
      const res = await api.adminForceDeleteStock(stockId, {
        reason: reason.trim(),
        settleHolders,
        refundCreator,
      });
      onDeleted(res);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to force-delete stock.');
    } finally {
      setPending(false);
    }
  };

  return (
    <AdminModal open={open} onClose={onClose} title={`Force-delete $${ticker}`}>
      <div className="space-y-4">
        <p className="font-body text-sm text-brand-textSecondary">
          The stock will disappear from discovery, leaderboards, and search. Holders' positions are
          settled into cash at the current curve price. The detail page resolves to a "removed"
          state instead of 404.
        </p>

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

        <label className="flex items-center gap-2 font-mono text-xs text-brand-textSecondary">
          <input
            type="checkbox"
            checked={settleHolders}
            onChange={(e) => setSettleHolders(e.target.checked)}
          />
          Settle holders at current price (recommended)
        </label>
        <label className="flex items-center gap-2 font-mono text-xs text-brand-textSecondary">
          <input
            type="checkbox"
            checked={refundCreator}
            onChange={(e) => setRefundCreator(e.target.checked)}
          />
          Refund the creator's $1,000 fee
        </label>

        {error ? <p className="font-mono text-xs text-brand-down">{error}</p> : null}

        <div className="flex justify-end gap-2">
          <Button type="button" variant="outline" onClick={onClose} disabled={pending}>
            Cancel
          </Button>
          <Button type="button" onClick={submit} disabled={pending || reason.trim().length === 0}>
            {pending ? 'Deleting…' : 'Force-delete'}
          </Button>
        </div>
      </div>
    </AdminModal>
  );
}
