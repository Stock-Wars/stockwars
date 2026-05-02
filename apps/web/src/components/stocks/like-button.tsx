'use client';

import { useAuthedApi } from '@/lib/use-authed-api';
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
    <button
      type="button"
      onClick={onClick}
      disabled={pending}
      aria-pressed={liked}
      aria-label={liked ? 'Unlike stock' : 'Like stock'}
      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 transition-colors disabled:opacity-50 ${
        liked
          ? 'border-brand-down/50 bg-brand-down/10 text-brand-down'
          : 'border-border bg-brand-surfaceElev text-brand-textSecondary hover:border-brand-down/40 hover:text-brand-down'
      }`}
    >
      <Heart size={iconPx} strokeWidth={2.25} className={liked ? 'fill-brand-down' : ''} />
      <span className={textCls}>{count}</span>
    </button>
  );
}
