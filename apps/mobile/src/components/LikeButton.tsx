import { Heart } from 'lucide-react-native';
import { useState } from 'react';
import { Pressable, StyleSheet, Text } from 'react-native';
import { useApi } from '../lib/api';
import { withAlpha } from '../lib/colors';
import { colors, radius, spacing } from '../lib/theme';

type Props = {
  stockId: string;
  liked: boolean;
  count: number;
  /** Notify the parent when the like state settles — markets list,
   *  stock detail card all use this to patch their local copy of
   *  the discovery item so the heart re-renders without a refetch. */
  onUpdated?: (next: { liked: boolean; count: number }) => void;
};

/**
 * Heart-toggle button. Optimistic: flips the heart + bumps the count
 * the instant the user taps, then hits `/api/stocks/:id/like` and
 * reconciles with the server response (rolling back on failure).
 * Same shape as web's `LikeButton` but compact for mobile rows.
 */
export function LikeButton({ stockId, liked, count, onUpdated }: Props) {
  const api = useApi();
  const [busy, setBusy] = useState(false);
  // Local state tracks the optimistic flip while the request is in
  // flight — when the server response lands we hand the truth to the
  // parent via `onUpdated`, which usually replaces these locals.
  const [localLiked, setLocalLiked] = useState(liked);
  const [localCount, setLocalCount] = useState(count);
  // Keep local in sync if the parent updates the props after a
  // reload (e.g. detail screen reload after trade fires a live
  // update). The shallow check avoids overwriting a fresh optimistic
  // flip with a stale prop pair.
  if (!busy && (localLiked !== liked || localCount !== count)) {
    setLocalLiked(liked);
    setLocalCount(count);
  }

  async function toggle() {
    if (busy) return;
    const nextLiked = !localLiked;
    const nextCount = Math.max(0, localCount + (nextLiked ? 1 : -1));
    setLocalLiked(nextLiked);
    setLocalCount(nextCount);
    setBusy(true);
    try {
      const res = await api.toggleStockLike(stockId);
      setLocalLiked(res.liked);
      setLocalCount(res.likeCount);
      onUpdated?.({ liked: res.liked, count: res.likeCount });
    } catch (err) {
      console.warn('[stockwars] toggleStockLike failed', err);
      // Roll back the optimistic flip.
      setLocalLiked(!nextLiked);
      setLocalCount(Math.max(0, nextCount + (nextLiked ? -1 : 1)));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Pressable
      onPress={(e) => {
        // Stop propagation so parents (StockCard, holder row) don't
        // also fire their own navigate-to-detail handlers.
        e.stopPropagation?.();
        void toggle();
      }}
      hitSlop={6}
      style={({ pressed }) => [
        styles.pill,
        localLiked ? styles.pillActive : null,
        pressed ? styles.pillPressed : null,
      ]}
      accessibilityRole="button"
      accessibilityLabel={localLiked ? 'Unlike' : 'Like'}
      accessibilityState={{ selected: localLiked }}
    >
      <Heart
        size={14}
        color={localLiked ? colors.primary : colors.textSecondary}
        fill={localLiked ? colors.primary : 'transparent'}
        strokeWidth={2.25}
      />
      <Text style={[styles.count, localLiked ? styles.countActive : null]}>{localCount}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: spacing.sm,
    paddingVertical: 4,
    borderRadius: radius.full,
    backgroundColor: colors.surfaceElev,
    borderWidth: 1,
    borderColor: colors.border,
    minHeight: 26,
  },
  pillActive: {
    backgroundColor: withAlpha(colors.primary, 0.12),
    borderColor: withAlpha(colors.primary, 0.4),
  },
  pillPressed: { transform: [{ scale: 0.96 }] },
  count: {
    fontFamily: 'Menlo',
    fontSize: 11,
    color: colors.textSecondary,
    fontWeight: '700',
  },
  countActive: { color: colors.primary },
});
