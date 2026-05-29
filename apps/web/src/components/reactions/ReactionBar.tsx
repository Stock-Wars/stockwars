'use client';

import { TRANSITIONS } from '@/lib/motion';
import { useAuthedApi } from '@/lib/use-authed-api';
import type { ReactionCounts, ReactionType } from '@stockwars/api-client';
import { AnimatePresence, motion } from 'framer-motion';
import { useCallback, useEffect, useRef, useState } from 'react';
import { REACTION_ICONS, REACTION_LABELS, REACTION_ORDER } from './icons';

type Props = {
  commentId: string;
  counts: ReactionCounts;
  viewerReaction: ReactionType | null;
  /**
   * Notifies the parent of an authoritative update from the server so
   * the comments list can refresh its locally-cached counts +
   * viewerReaction. Called after the PUT resolves successfully OR on
   * the live `reaction:changed` socket event for this comment.
   */
  onUpdated?: (next: { counts: ReactionCounts; viewerReaction: ReactionType | null }) => void;
};

/**
 * Inline reactions row. Pills for each non-zero type + a trailing "+"
 * that opens a 6-icon popover. Tap targets are 32px high / 28px min
 * width so they're comfortable on mobile (carrying the lesson from
 * polish.md about the hard-to-tap info buttons).
 *
 * Optimistic update on every click: bump local state immediately,
 * issue PUT, replace with server's authoritative response on resolve,
 * roll back on failure.
 */
export function ReactionBar({ commentId, counts, viewerReaction, onUpdated }: Props) {
  const api = useAuthedApi();
  const [localCounts, setLocalCounts] = useState<ReactionCounts>(counts);
  const [localViewer, setLocalViewer] = useState<ReactionType | null>(viewerReaction);
  const [popoverOpen, setPopoverOpen] = useState(false);
  const popoverRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);

  // Re-sync from props when the parent receives a live update.
  useEffect(() => {
    setLocalCounts(counts);
    setLocalViewer(viewerReaction);
  }, [counts, viewerReaction]);

  // Close popover on outside click + Escape.
  useEffect(() => {
    if (!popoverOpen) return;
    const onClick = (e: MouseEvent) => {
      const target = e.target as Node;
      if (popoverRef.current?.contains(target) || triggerRef.current?.contains(target)) return;
      setPopoverOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setPopoverOpen(false);
    };
    document.addEventListener('mousedown', onClick);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onClick);
      document.removeEventListener('keydown', onKey);
    };
  }, [popoverOpen]);

  const apply = useCallback(
    async (next: ReactionType | null) => {
      // Optimistic: shift counts based on (prev → next).
      const prev = localViewer;
      if (prev === next) return;
      const optimistic = { ...localCounts };
      if (prev) optimistic[prev] = Math.max(0, optimistic[prev] - 1);
      if (next) optimistic[next] = optimistic[next] + 1;
      setLocalCounts(optimistic);
      setLocalViewer(next);
      setPopoverOpen(false);
      try {
        const res = await api.setReaction(commentId, next);
        setLocalCounts(res.counts);
        setLocalViewer(res.viewerReaction);
        onUpdated?.({ counts: res.counts, viewerReaction: res.viewerReaction });
      } catch {
        // Roll back to whatever the parent props were on failure.
        setLocalCounts(counts);
        setLocalViewer(viewerReaction);
      }
    },
    [api, commentId, counts, localCounts, localViewer, onUpdated, viewerReaction],
  );

  const visiblePills = REACTION_ORDER.filter(
    (type) => localCounts[type] > 0 || type === localViewer,
  );

  return (
    <div className="relative mt-2 flex flex-wrap items-center gap-1.5">
      {visiblePills.map((type) => {
        const Icon = REACTION_ICONS[type];
        const isMine = localViewer === type;
        const count = localCounts[type];
        return (
          <motion.button
            key={type}
            type="button"
            whileTap={{ scale: 0.92 }}
            transition={TRANSITIONS.tap}
            onClick={() => apply(isMine ? null : type)}
            aria-label={`${REACTION_LABELS[type]} (${count})`}
            className={`inline-flex h-8 min-w-[44px] items-center gap-1 rounded-full border px-2.5 font-mono text-xs transition-colors ${
              isMine
                ? 'border-brand-lime bg-brand-lime/10 text-brand-lime'
                : 'border-border bg-brand-surfaceElev text-brand-textSecondary hover:border-brand-textPrimary'
            }`}
          >
            <Icon size={14} />
            {/* Re-mount the count span on each value change so the
                slide-up animation runs (otherwise React would just
                update the text node in place with no visual cue). */}
            <motion.span
              key={count}
              initial={{ y: 8, opacity: 0 }}
              animate={{ y: 0, opacity: 1 }}
              transition={TRANSITIONS.tap}
            >
              {count}
            </motion.span>
          </motion.button>
        );
      })}
      <motion.button
        ref={triggerRef}
        type="button"
        whileTap={{ scale: 0.92 }}
        transition={TRANSITIONS.tap}
        onClick={() => setPopoverOpen((v) => !v)}
        aria-label="Add reaction"
        className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-border bg-brand-surfaceElev font-mono text-sm text-brand-textSecondary hover:border-brand-textPrimary hover:text-brand-textPrimary"
      >
        +
      </motion.button>
      <AnimatePresence>
        {popoverOpen ? (
          <motion.div
            ref={popoverRef}
            initial={{ opacity: 0, scale: 0.95, y: -4 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.95, y: -4 }}
            transition={TRANSITIONS.dropdown}
            // Anchor ABOVE the bar (`bottom-10`) so the popover doesn't
            // extend into the next comment row or get clipped by the
            // chat list's overflow scroll. With ~36px popover height +
            // 4px gap, sits comfortably above the trigger button.
            className="absolute left-0 bottom-10 z-20 flex gap-1 rounded-lg border border-border bg-brand-surfaceElev p-1.5 shadow-lg"
          >
            {REACTION_ORDER.map((type) => {
              const Icon = REACTION_ICONS[type];
              const isMine = localViewer === type;
              return (
                <motion.button
                  key={type}
                  type="button"
                  whileTap={{ scale: 0.92 }}
                  transition={TRANSITIONS.tap}
                  title={REACTION_LABELS[type]}
                  aria-label={REACTION_LABELS[type]}
                  onClick={() => apply(isMine ? null : type)}
                  className={`inline-flex h-9 w-9 items-center justify-center rounded-md transition-colors ${
                    isMine ? 'bg-brand-lime/20 ring-1 ring-brand-lime' : 'hover:bg-brand-surface'
                  }`}
                >
                  <Icon size={20} />
                </motion.button>
              );
            })}
          </motion.div>
        ) : null}
      </AnimatePresence>
    </div>
  );
}
