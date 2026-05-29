'use client';

import { AdminModal } from '@/components/admin/AdminModal';
import { Button } from '@/components/ui/button';
import { useAuthedApi } from '@/lib/use-authed-api';
import type {
  AdminReportAction,
  ApiClient,
  ReportListItem,
  ReportStatus,
} from '@stockwars/api-client';
import { useEffect, useMemo, useState } from 'react';

// DUPLICATE was a third disposition early on but turned out unused —
// admins always reach for APPROVED / REJECTED. Removed from the UI to
// cut decision-fatigue noise; the API + DB enum still accept it for
// any legacy rows.
type Disposition = 'APPROVED' | 'REJECTED';

type ApprovalActionKind =
  | 'none'
  | 'force_delete_stock'
  | 'delete_comment'
  | 'issue_strike'
  | 'issue_ban';

/**
 * Resolve a report. Two phases:
 *   1. Pick disposition (APPROVED / REJECTED / DUPLICATE).
 *   2. If APPROVED, optionally chain a follow-up action — the action
 *      shape depends on what the report targeted (stock vs comment
 *      vs user). The admin can also approve with action=none, which
 *      just closes the report.
 *
 * Resolution note is optional but encouraged — it ends up in the
 * audit trail (ModerationReport.resolution + ModLog.reason).
 */
export function ResolveReportModal({
  report,
  open,
  onClose,
  onResolved,
}: {
  report: ReportListItem | null;
  open: boolean;
  onClose: () => void;
  onResolved: (reportId: string, status: ReportStatus) => void;
}): JSX.Element | null {
  const api = useAuthedApi();
  const [status, setStatus] = useState<Disposition>('APPROVED');
  const [resolution, setResolution] = useState('');
  const [actionKind, setActionKind] = useState<ApprovalActionKind>('none');
  const [actionReason, setActionReason] = useState('');
  const [settleHolders, setSettleHolders] = useState(true);
  const [refundCreator, setRefundCreator] = useState(false);
  const [evidence, setEvidence] = useState('');
  // Ban duration in days. Empty = permanent; non-empty parses to a
  // number on submit. The input is shown only when the admin picks
  // the `issue_ban` action.
  const [banDays, setBanDays] = useState('');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Reset form whenever the modal opens for a new report. Without
  // this, opening a second report after a successful resolve would
  // carry forward stale fields.
  // biome-ignore lint/correctness/useExhaustiveDependencies: report?.id is an intentional reset trigger when a new report opens
  useEffect(() => {
    if (!open) return;
    setStatus('APPROVED');
    setResolution('');
    setActionKind('none');
    setActionReason('');
    setSettleHolders(true);
    setRefundCreator(false);
    setEvidence('');
    setBanDays('');
    setError(null);
  }, [open, report?.id]);

  const allowedActions = useMemo<readonly ApprovalActionKind[]>(() => {
    if (!report) return ['none'];
    if (status !== 'APPROVED') return ['none'];
    switch (report.targetType) {
      case 'STOCK':
        return ['none', 'force_delete_stock', 'issue_strike', 'issue_ban'] as const;
      case 'COMMENT':
        return ['none', 'delete_comment', 'issue_strike', 'issue_ban'] as const;
      case 'USER':
        return ['none', 'issue_strike', 'issue_ban'] as const;
    }
  }, [report, status]);

  // If the disposition flips away from APPROVED, force action back
  // to none — the followup ladder only makes sense on approval.
  useEffect(() => {
    if (status !== 'APPROVED' && actionKind !== 'none') setActionKind('none');
  }, [status, actionKind]);

  if (!report) return null;

  const submit = async () => {
    setError(null);
    setPending(true);
    try {
      const action = buildActionPayload({
        actionKind,
        report,
        actionReason,
        settleHolders,
        refundCreator,
        evidence,
        banDays,
      });
      await runResolve(api, report.id, status, resolution.trim() || null, action);
      onResolved(report.id, status);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to resolve report.');
    } finally {
      setPending(false);
    }
  };

  return (
    <AdminModal open={open} onClose={onClose} title={`Resolve report · ${report.targetType}`}>
      <div className="space-y-4">
        <ReportSummary report={report} />

        <fieldset className="space-y-2">
          <legend className="font-mono text-[10px] uppercase tracking-wider text-brand-textSecondary">
            Disposition
          </legend>
          <div className="flex gap-2">
            {(['APPROVED', 'REJECTED'] as const).map((d) => (
              <button
                key={d}
                type="button"
                onClick={() => setStatus(d)}
                className={`rounded-md border px-3 py-1.5 font-mono text-xs uppercase tracking-wider ${
                  status === d
                    ? 'border-brand-lime bg-brand-lime text-brand-midnight'
                    : 'border-border text-brand-textSecondary hover:text-brand-textPrimary'
                }`}
              >
                {d}
              </button>
            ))}
          </div>
        </fieldset>

        <label className="block">
          <span className="font-mono text-[10px] uppercase tracking-wider text-brand-textSecondary">
            Resolution note (optional, ≤ 500)
          </span>
          <textarea
            value={resolution}
            onChange={(e) => setResolution(e.target.value)}
            maxLength={500}
            rows={2}
            className="mt-1 block w-full rounded-md border border-border bg-brand-surface p-2 font-body text-sm text-brand-textPrimary"
          />
        </label>

        {status === 'APPROVED' ? (
          <fieldset className="space-y-2">
            <legend className="font-mono text-[10px] uppercase tracking-wider text-brand-textSecondary">
              Follow-up action
            </legend>
            <select
              value={actionKind}
              onChange={(e) => setActionKind(e.target.value as ApprovalActionKind)}
              className="block w-full rounded-md border border-border bg-brand-surface p-2 font-body text-sm text-brand-textPrimary"
            >
              {allowedActions.map((a) => (
                <option key={a} value={a}>
                  {ACTION_LABELS[a]}
                </option>
              ))}
            </select>

            {actionKind === 'force_delete_stock' ? (
              <div className="space-y-2 rounded-md border border-border p-2">
                <label className="flex items-center gap-2 font-mono text-xs text-brand-textSecondary">
                  <input
                    type="checkbox"
                    checked={settleHolders}
                    onChange={(e) => setSettleHolders(e.target.checked)}
                  />
                  Settle holders at current price
                </label>
                <label className="flex items-center gap-2 font-mono text-xs text-brand-textSecondary">
                  <input
                    type="checkbox"
                    checked={refundCreator}
                    onChange={(e) => setRefundCreator(e.target.checked)}
                  />
                  Refund the creator's $1,000 fee
                </label>
              </div>
            ) : null}

            {actionKind === 'issue_strike' ? (
              <label className="block">
                <span className="font-mono text-[10px] uppercase tracking-wider text-brand-textSecondary">
                  Evidence (optional)
                </span>
                <input
                  type="text"
                  value={evidence}
                  onChange={(e) => setEvidence(e.target.value)}
                  maxLength={500}
                  className="mt-1 block w-full rounded-md border border-border bg-brand-surface p-2 font-body text-sm text-brand-textPrimary"
                />
              </label>
            ) : null}

            {actionKind === 'issue_ban' ? (
              <label className="block">
                <span className="font-mono text-[10px] uppercase tracking-wider text-brand-textSecondary">
                  Ban duration (days, blank = permanent)
                </span>
                <input
                  type="number"
                  min={1}
                  max={365}
                  value={banDays}
                  onChange={(e) => setBanDays(e.target.value)}
                  placeholder="permanent"
                  className="mt-1 block w-full rounded-md border border-border bg-brand-surface p-2 font-body text-sm text-brand-textPrimary"
                />
                <p className="mt-1 font-mono text-[10px] text-brand-textSecondary">
                  Bypasses the three-strike ladder. Admin accounts can't be banned.
                </p>
              </label>
            ) : null}

            {actionKind !== 'none' ? (
              <label className="block">
                <span className="font-mono text-[10px] uppercase tracking-wider text-brand-textSecondary">
                  Action reason (≤ 500, required)
                </span>
                <input
                  type="text"
                  value={actionReason}
                  onChange={(e) => setActionReason(e.target.value)}
                  maxLength={500}
                  className="mt-1 block w-full rounded-md border border-border bg-brand-surface p-2 font-body text-sm text-brand-textPrimary"
                />
              </label>
            ) : null}
          </fieldset>
        ) : null}

        {error ? <p className="font-mono text-xs text-brand-down">{error}</p> : null}

        <div className="flex justify-end gap-2">
          <Button type="button" variant="outline" onClick={onClose} disabled={pending}>
            Cancel
          </Button>
          <Button
            type="button"
            onClick={submit}
            disabled={pending || (actionKind !== 'none' && actionReason.trim().length === 0)}
          >
            {pending ? 'Resolving…' : 'Apply'}
          </Button>
        </div>
      </div>
    </AdminModal>
  );
}

const ACTION_LABELS: Record<ApprovalActionKind, string> = {
  none: 'No follow-up action',
  force_delete_stock: 'Force-delete stock',
  delete_comment: 'Delete comment',
  issue_strike: 'Issue strike',
  issue_ban: 'Issue ban',
};

function buildActionPayload(args: {
  actionKind: ApprovalActionKind;
  report: ReportListItem;
  actionReason: string;
  settleHolders: boolean;
  refundCreator: boolean;
  evidence: string;
  banDays: string;
}): AdminReportAction {
  const reason = args.actionReason.trim();
  if (args.actionKind === 'none') return { kind: 'none' };
  if (args.actionKind === 'force_delete_stock') {
    return {
      kind: 'force_delete_stock',
      stockId: args.report.targetId,
      reason,
      settleHolders: args.settleHolders,
      refundCreator: args.refundCreator,
    };
  }
  if (args.actionKind === 'delete_comment') {
    if (args.report.target.kind !== 'comment') {
      throw new Error('Cannot delete: report target is not a comment.');
    }
    return {
      kind: 'delete_comment',
      stockId: '', // Backend resolves the stockId from the comment itself.
      commentId: args.report.targetId,
      reason,
    };
  }
  if (args.actionKind === 'issue_strike' || args.actionKind === 'issue_ban') {
    // Resolve the target user the same way for both strike + ban:
    // stock report → creator, comment report → author, user report →
    // the user themselves.
    let targetUserId: string;
    if (args.report.targetType === 'USER') {
      targetUserId = args.report.targetId;
    } else if (args.report.target.kind === 'comment') {
      targetUserId = args.report.target.userId;
    } else if (args.report.target.kind === 'stock') {
      targetUserId = args.report.target.creatorId;
    } else {
      throw new Error(
        `Cannot identify the target user for a ${args.actionKind === 'issue_ban' ? 'ban' : 'strike'} — the target row is gone.`,
      );
    }
    if (args.actionKind === 'issue_strike') {
      return {
        kind: 'issue_strike',
        targetUserId,
        reason,
        evidence: args.evidence.trim() || null,
      };
    }
    // Blank/0/invalid days input → permanent ban (the API accepts
    // `null` and applies the perma-ban sentinel).
    const daysNum = Number(args.banDays.trim());
    const days =
      Number.isFinite(daysNum) && daysNum >= 1 && daysNum <= 365 ? Math.floor(daysNum) : null;
    return { kind: 'issue_ban', targetUserId, reason, days };
  }
  throw new Error(`Unknown action kind: ${args.actionKind as string}`);
}

async function runResolve(
  api: ApiClient,
  reportId: string,
  status: Disposition,
  resolution: string | null,
  action: AdminReportAction,
): Promise<void> {
  // delete_comment requires the stockId, which the comment-target
  // snapshot doesn't include. Look it up via the existing comments
  // surface — falls back to letting the server reject if absent.
  // (Keeping this simple: delete_comment is rare; an extra round-trip
  // is acceptable on the admin path.)
  await api.adminResolveReport(reportId, {
    status,
    resolution: resolution ?? null,
    action,
  });
}

function ReportSummary({ report }: { report: ReportListItem }): JSX.Element {
  const targetText = (() => {
    switch (report.target.kind) {
      case 'stock':
        return `$${report.target.ticker} — ${report.target.displayName}`;
      case 'comment':
        return `comment by @${report.target.username} on $${report.target.stockTicker}`;
      case 'user':
        return `@${report.target.username}`;
      case 'missing':
        return `${report.targetType.toLowerCase()} ${report.targetId} (missing)`;
    }
  })();
  return (
    <div className="rounded-md border border-border bg-brand-surface p-3">
      <div className="font-mono text-[10px] uppercase tracking-wider text-brand-textSecondary">
        Target
      </div>
      <div className="font-body text-sm text-brand-textPrimary">{targetText}</div>
      <div className="mt-1 font-mono text-[10px] uppercase tracking-wider text-brand-textSecondary">
        Reason: {report.reason} · Reporter: @{report.reporter?.username ?? 'system'}
      </div>
      {report.detail ? (
        <p className="mt-2 whitespace-pre-wrap break-words font-body text-xs text-brand-textSecondary">
          {report.detail}
        </p>
      ) : null}
    </div>
  );
}
