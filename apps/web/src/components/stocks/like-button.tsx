'use client';

import { TRANSITIONS } from '@/lib/motion';
import { useAuthedApi } from '@/lib/use-authed-api';
import { AnimatePresence, motion } from 'framer-motion';
import { Heart } from 'lucide-react';
import { useCallback, useState } from 'react';

/**
 * Heart-shaped like toggle. Optimistic flip on click; rolls back on
 * server failure. The parent owns the canonical liked + count state
 * (and is responsible for re-rendering us with fresh props after
 * any external update like a live socket event).
 *
 * Click bubbling: the button calls preventDefault + stopPropagation
 * so a heart inside a clickable card doesn't also navigate.
 */
export function LikeButton({
  stockId,
  liked,
  count,
  onUpdated,
  size = 'sm',
}: {
  stockId: string;
  liked: boolean;
  count: number;
  onUpdated: (next: { liked: boolean; count: number }) => void;
  /** Visual scale — 'sm' for cards, 'md' for the stock detail page. */
  size?: 'sm' | 'md';
}) {
  const api = useAuthedApi();
  const [pending, setPending] = useState(false);

  const onClick = useCallback(
    async (e: React.MouseEvent<HTMLButtonElement>) => {
      e.preventDefault();
      e.stopPropagation();
      if (pending) return;
      const prevLiked = liked;
      const prevCount = count;
      // Optimistic: flip immediately. Server returns the
      // authoritative count which we re-apply on success.
      const optimisticLiked = !liked;
      const optimisticCount = liked ? Math.max(0, count - 1) : count + 1;
      onUpdated({ liked: optimisticLiked, count: optimisticCount });
      setPending(true);
      try {
        const res = await api.toggleStockLike(stockId);
        onUpdated({ liked: res.liked, count: res.likeCount });
      } catch {
        onUpdated({ liked: prevLiked, count: prevCount });
      } finally {
        setPending(false);
      }
    },
    [api, count, liked, onUpdated, pending, stockId],
  );

  const iconPx = size === 'md' ? 18 : 14;
  const textCls = size === 'md' ? 'font-mono text-sm' : 'font-mono text-[11px]';
  return (
    <motion.button
      type="button"
      onClick={onClick}
      disabled={pending}
      whileTap={{ scale: 0.9 }}
      transition={TRANSITIONS.tap}
      aria-pressed={liked}
      aria-label={liked ? 'Unlike stock' : 'Like stock'}
      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 transition-colors disabled:opacity-50 ${
        liked
          ? 'border-brand-down/50 bg-brand-down/10 text-brand-down'
          : 'border-border bg-brand-surfaceElev text-brand-textSecondary hover:border-brand-down/40 hover:text-brand-down'
      }`}
    >
      {/* Two hearts cross-faded on `liked` so we can run a one-shot
          burst animation on the filled state without the icon
          jumping when liked flips. The hollow heart stays static. */}
      <span
        className="relative inline-flex h-[14px] w-[14px] items-center justify-center"
        style={{ height: iconPx, width: iconPx }}
      >
        <Heart size={iconPx} strokeWidth={2.25} className="absolute inset-0" />
        <AnimatePresence>
          {liked ? (
            <motion.span
              key="filled"
              initial={{ scale: 0.5, opacity: 0 }}
              animate={{ scale: [0.5, 1.25, 1], opacity: 1 }}
              exit={{ scale: 0.6, opacity: 0 }}
              transition={{ duration: 0.3, ease: [0.16, 1, 0.3, 1] }}
              className="absolute inset-0"
            >
              <Heart size={iconPx} strokeWidth={2.25} className="fill-brand-down" />
            </motion.span>
          ) : null}
        </AnimatePresence>
      </span>
      {/* Count flips with a slide-up so a like (or someone else's
          like via a live update) gets a small visual nod. */}
      <motion.span
        key={count}
        initial={{ y: 6, opacity: 0 }}
        animate={{ y: 0, opacity: 1 }}
        transition={TRANSITIONS.tap}
        className={textCls}
      >
        {count}
      </motion.span>
    </motion.button>
  );
}
