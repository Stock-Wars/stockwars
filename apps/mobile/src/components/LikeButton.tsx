import { Heart } from 'lucide-react-native';
import { useState } from 'react';
import { Pressable, StyleSheet, Text } from 'react-native';
import Animated, {
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withSequence,
  withTiming,
} from 'react-native-reanimated';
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
  /** Stop the press from bubbling to the parent (StockCard's
   *  tap-to-detail Pressable). Default true. */
  stopPropagation?: boolean;
};

const HEART_RED = '#FF4D6D';

/**
 * Heart-toggle button. Red brand color (matches the "rekt" tone in
 * web's reaction set), Reanimated scale-pop on tap, optimistic state
 * with rollback on failure.
 *
 * Sits in two surfaces:
 *   - Stock detail's ticker row (next to view count)
 *   - StockCard footer in Markets/Boards (taps shouldn't open the
 *     stock — `stopPropagation` handles that)
 */
export function LikeButton({ stockId, liked, count, onUpdated, stopPropagation = true }: Props) {
  const api = useApi();
  const [busy, setBusy] = useState(false);
  const [localLiked, setLocalLiked] = useState(liked);
  const [localCount, setLocalCount] = useState(count);
  // Keep local in sync if the parent updates the props after a
  // reload. The busy-check avoids overwriting a fresh optimistic
  // flip with a stale prop pair.
  if (!busy && (localLiked !== liked || localCount !== count)) {
    setLocalLiked(liked);
    setLocalCount(count);
  }

  // Scale-pop animation. Sequence: shrink to 0.7 fast, overshoot to
  // 1.25, settle to 1.0 — a classic heart "pop". Drives a single
  // shared value with `withSequence` so the whole keyframe runs on
  // the UI thread.
  const scale = useSharedValue(1);
  const animatedStyle = useAnimatedStyle(() => ({
    transform: [{ scale: scale.value }],
  }));

  function playPop() {
    scale.value = withSequence(
      withTiming(0.7, { duration: 90, easing: Easing.out(Easing.quad) }),
      withTiming(1.25, { duration: 140, easing: Easing.out(Easing.back(2)) }),
      withTiming(1, { duration: 120, easing: Easing.inOut(Easing.quad) }),
    );
  }

  async function toggle() {
    if (busy) return;
    const nextLiked = !localLiked;
    const nextCount = Math.max(0, localCount + (nextLiked ? 1 : -1));
    setLocalLiked(nextLiked);
    setLocalCount(nextCount);
    playPop();
    setBusy(true);
    try {
      const res = await api.toggleStockLike(stockId);
      setLocalLiked(res.liked);
      setLocalCount(res.likeCount);
      onUpdated?.({ liked: res.liked, count: res.likeCount });
    } catch (err) {
      console.warn('[stockwars] toggleStockLike failed', err);
      setLocalLiked(!nextLiked);
      setLocalCount(Math.max(0, nextCount + (nextLiked ? -1 : 1)));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Pressable
      onPress={(e) => {
        if (stopPropagation) e.stopPropagation?.();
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
      <Animated.View style={animatedStyle}>
        <Heart
          size={14}
          color={localLiked ? HEART_RED : colors.textSecondary}
          fill={localLiked ? HEART_RED : 'transparent'}
          strokeWidth={2.25}
        />
      </Animated.View>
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
    backgroundColor: withAlpha(colors.danger, 0.1),
    borderColor: withAlpha(colors.danger, 0.45),
  },
  pillPressed: { transform: [{ scale: 0.96 }] },
  count: {
    fontFamily: 'Menlo',
    fontSize: 11,
    color: colors.textSecondary,
    fontWeight: '700',
  },
  countActive: { color: HEART_RED },
});
