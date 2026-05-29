'use client';

import { AdminModal } from '@/components/admin/AdminModal';
import { Button } from '@/components/ui/button';
import { useAuthedApi } from '@/lib/use-authed-api';
import type { AdminForceRenameResponse } from '@stockwars/api-client';
import { useState } from 'react';

/**
 * Rename a stock without consent. The first force-rename preserves the
 * original ticker/name in the audit trail; subsequent renames don't
 * overwrite that pin.
 */
export function ForceRenameStockModal({
  stockId,
  currentTicker,
  currentName,
  open,
  onClose,
  onRenamed,
}: {
  stockId: string;
  currentTicker: string;
  currentName: string;
  open: boolean;
  onClose: () => void;
  onRenamed: (result: AdminForceRenameResponse) => void;
}): JSX.Element {
  const api = useAuthedApi();
  const [newTicker, setNewTicker] = useState(currentTicker);
  const [newName, setNewName] = useState(currentName);
  const [reason, setReason] = useState('');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async () => {
    setError(null);
    setPending(true);
    try {
      const res = await api.adminForceRenameStock(stockId, {
        newTicker: newTicker.trim().toUpperCase(),
        newName: newName.trim(),
        reason: reason.trim(),
      });
      onRenamed(res);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to rename stock.');
    } finally {
      setPending(false);
    }
  };

  const dirty =
    newTicker.trim().toUpperCase() !== currentTicker.toUpperCase() ||
    newName.trim() !== currentName.trim();

  return (
    <AdminModal open={open} onClose={onClose} title={`Force-rename $${currentTicker}`}>
      <div className="space-y-4">
        <label className="block">
          <span className="font-mono text-[10px] uppercase tracking-wider text-brand-textSecondary">
            New ticker (1-10 chars, A-Z 0-9)
          </span>
          <input
            type="text"
            value={newTicker}
            onChange={(e) => setNewTicker(e.target.value.toUpperCase())}
            maxLength={10}
            className="mt-1 block w-full rounded-md border border-border bg-brand-surface p-2 font-mono text-sm text-brand-textPrimary"
          />
        </label>

        <label className="block">
          <span className="font-mono text-[10px] uppercase tracking-wider text-brand-textSecondary">
            New display name (1-32 chars)
          </span>
          <input
            type="text"
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            maxLength={32}
            className="mt-1 block w-full rounded-md border border-border bg-brand-surface p-2 font-body text-sm text-brand-textPrimary"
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
            rows={2}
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
            disabled={pending || !dirty || reason.trim().length === 0}
          >
            {pending ? 'Renaming…' : 'Force-rename'}
          </Button>
        </div>
      </div>
    </AdminModal>
  );
}
