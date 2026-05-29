'use client';

import { ReportModal } from '@/components/reports/ReportModal';
import type { ReportTargetType } from '@stockwars/api-client';
import { Flag } from 'lucide-react';
import { useState } from 'react';

/**
 * Phase 6: trigger for the user-initiated report flow. Three variants:
 *
 *   - `chip` — matches ShareButton's chip style with a "Report" label.
 *     Use on stock detail and user profile pages where the button
 *     sits next to Share in a row of action buttons.
 *   - `icon` — flag-only square button matching ShareButton's icon
 *     variant. Use on tight surfaces (market cards, leaderboard rows).
 *   - `inline` — small lowercase text, matches the action row inside
 *     a comment ("reply / show replies / delete"). Use on each
 *     comment + reply.
 *
 * Self-report guard happens at the call site — pass `currentUserId`
 * matched to the target's owner id and skip mounting the button when
 * they line up. The button itself stays presentation-only.
 */
export type ReportButtonProps = {
  targetType: ReportTargetType;
  targetId: string;
  /** Short label shown in the modal header so the user knows what
   *  they're reporting (e.g. "$DOGE", "@alice", "this comment"). */
  targetLabel: string;
  variant?: 'chip' | 'icon' | 'inline';
  size?: 'sm' | 'md';
  className?: string;
};

export function ReportButton({
  targetType,
  targetId,
  targetLabel,
  variant = 'chip',
  size = 'md',
  className,
}: ReportButtonProps): JSX.Element {
  const [open, setOpen] = useState(false);

  if (variant === 'inline') {
    return (
      <>
        <button
          type="button"
          onClick={() => setOpen(true)}
          className={`text-brand-textSecondary hover:text-brand-down ${className ?? ''}`}
          aria-label={`Report ${targetLabel}`}
        >
          report
        </button>
        <ReportModal
          open={open}
          onClose={() => setOpen(false)}
          targetType={targetType}
          targetId={targetId}
          targetLabel={targetLabel}
        />
      </>
    );
  }

  const sizeClasses = size === 'sm' ? 'h-8 px-3 text-xs' : 'h-9 px-4 text-sm';
  const iconSize = size === 'sm' ? 'h-3.5 w-3.5' : 'h-4 w-4';

  if (variant === 'icon') {
    // Square icon-only button — matches ShareButton's icon variant
    // visually so they align side-by-side on cards.
    return (
      <>
        <button
          type="button"
          onClick={() => setOpen(true)}
          aria-label={`Report ${targetLabel}`}
          className={`inline-flex h-8 w-8 items-center justify-center rounded-md border border-border bg-brand-surface text-brand-textSecondary hover:border-brand-down/40 hover:text-brand-down ${className ?? ''}`}
        >
          <Flag className={iconSize} />
        </button>
        <ReportModal
          open={open}
          onClose={() => setOpen(false)}
          targetType={targetType}
          targetId={targetId}
          targetLabel={targetLabel}
        />
      </>
    );
  }

  // Chip — visually mirrors the existing ShareButton.
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label={`Report ${targetLabel}`}
        className={`inline-flex items-center gap-2 rounded-md border border-border bg-brand-surface text-brand-textPrimary hover:border-brand-down/40 ${sizeClasses} ${className ?? ''}`}
      >
        <Flag className={iconSize} />
        <span>Report</span>
      </button>
      <ReportModal
        open={open}
        onClose={() => setOpen(false)}
        targetType={targetType}
        targetId={targetId}
        targetLabel={targetLabel}
      />
    </>
  );
}
