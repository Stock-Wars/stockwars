'use client';

import { Button } from '@/components/ui/button';
import { TRANSITIONS } from '@/lib/motion';
import { useAuthedApi } from '@/lib/use-authed-api';
import { ApiError, type ReportReason, type ReportTargetType } from '@stockwars/api-client';
import { AnimatePresence, motion } from 'framer-motion';
import { useEffect, useState } from 'react';

/**
 * Phase 6: user-initiated report flow. Reason picker + optional 500-char
 * detail textarea. Submits to `POST /api/reports`; the server enforces
 * the rate-limit (one report per (reporter, target)) and returns 409
 * with `error: 'already_reported'` if the user already filed one.
 *
 * Confirmation copy stays vague — never promise a timeline. The admin
 * 24h SLA is internal; the user just needs to know it's been received.
 */
const REASON_LABELS: Record<ReportReason, string> = {
  HATE_SPEECH: 'Hate speech',
  SEXUAL_CONTENT: 'Sexual content',
  TARGETED_HARASSMENT: 'Targeted harassment',
  REAL_PERSON_NONFAMOUS: 'Names a real, non-public person',
  SPAM: 'Spam',
  OTHER: 'Other',
};

const REASON_ORDER: ReportReason[] = [
  'TARGETED_HARASSMENT',
  'HATE_SPEECH',
  'SEXUAL_CONTENT',
  'REAL_PERSON_NONFAMOUS',
  'SPAM',
  'OTHER',
];

type Phase = 'form' | 'success' | 'duplicate';

export function ReportModal({
  open,
  onClose,
  targetType,
  targetId,
  /** Short label of the thing being reported, for the modal heading. */
  targetLabel,
}: {
  open: boolean;
  onClose: () => void;
  targetType: ReportTargetType;
  targetId: string;
  targetLabel: string;
}): JSX.Element {
  const api = useAuthedApi();
  const [phase, setPhase] = useState<Phase>('form');
  const [reason, setReason] = useState<ReportReason>('TARGETED_HARASSMENT');
  const [detail, setDetail] = useState('');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Reset whenever the modal opens for a new target.
  // biome-ignore lint/correctness/useExhaustiveDependencies: targetId is an intentional reset trigger when the modal opens for a new target
  useEffect(() => {
    if (!open) return;
    setPhase('form');
    setReason('TARGETED_HARASSMENT');
    setDetail('');
    setError(null);
  }, [open, targetId]);

  // Esc dismisses (matches AdminModal behavior).
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  const submit = async () => {
    setPending(true);
    setError(null);
    try {
      await api.createReport({
        targetType,
        targetId,
        reason,
        detail: detail.trim() || null,
      });
      setPhase('success');
    } catch (err) {
      if (err instanceof ApiError && err.status === 409) {
        setPhase('duplicate');
      } else {
        setError(err instanceof Error ? err.message : 'Failed to submit report.');
      }
    } finally {
      setPending(false);
    }
  };

  return (
    <AnimatePresence>
      {open ? (
        // biome-ignore lint/a11y/useSemanticElements: custom framer-motion overlay; native <dialog> doesn't fit the animated portal pattern
        <motion.div
          role="dialog"
          aria-modal="true"
          aria-label="Report"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={TRANSITIONS.modal}
          className="fixed inset-0 z-50 flex items-center justify-center bg-brand-midnight/80 px-4"
          onClick={onClose}
          onKeyDown={(e) => {
            if (e.key === 'Escape') onClose();
          }}
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.96, y: 8 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 8 }}
            transition={TRANSITIONS.modal}
            className="w-full max-w-md rounded-xl border border-border bg-brand-surfaceElev p-6 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
            onKeyDown={(e) => e.stopPropagation()}
            role="document"
          >
            <h2 className="mb-1 font-display text-lg text-brand-textPrimary">Report</h2>
            <p className="mb-4 font-body text-xs text-brand-textSecondary">{targetLabel}</p>

            {phase === 'form' ? (
              <div className="space-y-4">
                <fieldset className="space-y-2">
                  <legend className="font-mono text-[10px] uppercase tracking-wider text-brand-textSecondary">
                    Why?
                  </legend>
                  <div className="grid gap-1">
                    {REASON_ORDER.map((r) => (
                      <label
                        key={r}
                        className={`flex cursor-pointer items-center gap-2 rounded-md border px-3 py-2 font-body text-sm ${
                          reason === r
                            ? 'border-brand-lime bg-brand-lime/10 text-brand-textPrimary'
                            : 'border-border text-brand-textSecondary hover:bg-brand-surface'
                        }`}
                      >
                        <input
                          type="radio"
                          name="report-reason"
                          value={r}
                          checked={reason === r}
                          onChange={() => setReason(r)}
                          className="accent-brand-lime"
                        />
                        {REASON_LABELS[r]}
                      </label>
                    ))}
                  </div>
                </fieldset>

                <label className="block">
                  <span className="font-mono text-[10px] uppercase tracking-wider text-brand-textSecondary">
                    Anything we should know? (optional, ≤ 500)
                  </span>
                  <textarea
                    value={detail}
                    onChange={(e) => setDetail(e.target.value)}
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
                  <Button type="button" onClick={submit} disabled={pending}>
                    {pending ? 'Sending…' : 'Send report'}
                  </Button>
                </div>
              </div>
            ) : phase === 'success' ? (
              <div className="space-y-4">
                <p className="font-body text-sm text-brand-textPrimary">
                  Thanks. We&apos;ll review it.
                </p>
                <div className="flex justify-end">
                  <Button type="button" onClick={onClose}>
                    Done
                  </Button>
                </div>
              </div>
            ) : (
              <div className="space-y-4">
                <p className="font-body text-sm text-brand-textPrimary">
                  You&apos;ve already reported this. We&apos;re on it.
                </p>
                <div className="flex justify-end">
                  <Button type="button" onClick={onClose}>
                    Close
                  </Button>
                </div>
              </div>
            )}
          </motion.div>
        </motion.div>
      ) : null}
    </AnimatePresence>
  );
}
