import { useEffect } from 'react';
import { StyleSheet, View, type ViewStyle } from 'react-native';
import Animated, {
  Easing,
  cancelAnimation,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withSequence,
  withTiming,
} from 'react-native-reanimated';
import { colors } from '../lib/theme';

type LoaderSize = 'sm' | 'md' | 'lg';

const SIZES: Record<LoaderSize, { dot: number; gap: number; bounce: number }> = {
  sm: { dot: 5, gap: 4, bounce: 4 },
  md: { dot: 7, gap: 5, bounce: 6 },
  lg: { dot: 11, gap: 7, bounce: 10 },
};

const DEFAULT_COLORS: readonly [string, string, string] = [
  colors.primary, // lime
  colors.danger, // red
  colors.primary, // lime
];

// Lime dots disappear against the brand-lime button background — on
// those surfaces we swap the lime dots for midnight so the loader
// stays legible. Red stays as-is; it reads on both backgrounds.
const ON_LIME_COLORS: readonly [string, string, string] = [
  colors.background, // midnight
  colors.danger, // red
  colors.background, // midnight
];

type Tone = 'default' | 'onLime';

type Props = {
  size?: LoaderSize;
  tone?: Tone;
  /** Explicit colors override `tone`. */
  colors?: readonly [string, string, string];
  style?: ViewStyle;
};

/**
 * Three-dot bouncing loader for inline button + small-surface use.
 * Mobile port of the user-supplied StockWarsDots web component:
 * three dots, each bouncing on a 0.6s ease-in-out loop with 0.15s
 * staggered delay between them. Lime / red / lime by default to
 * match the brand pair.
 *
 * Inline buttons get the loader (Post, Reply, Buy, Sell, Submit
 * report, etc.). Big page-load surfaces still use the 3D orbit.
 * Toggles (Switch) should not show a loader at all — the switch
 * itself is the affordance.
 */
export function StockWarsDots({ size = 'sm', tone = 'default', colors: dotColors, style }: Props) {
  const resolved = dotColors ?? (tone === 'onLime' ? ON_LIME_COLORS : DEFAULT_COLORS);
  return <StockWarsDotsInner size={size} dotColors={resolved} style={style} />;
}

function StockWarsDotsInner({
  size,
  dotColors,
  style,
}: {
  size: LoaderSize;
  dotColors: readonly [string, string, string];
  style?: ViewStyle;
}) {
  const t = useSharedValue(0);

  useEffect(() => {
    // 0 → 1 → 0 keyframe ramps via Reanimated. Each dot reads `t`
    // through its own phase offset (0, 0.25, 0.5 of the cycle) to
    // get the 0.15s stagger the web CSS uses (0.15 / 0.6 = 0.25).
    t.value = withRepeat(
      withSequence(withTiming(1, { duration: 600, easing: Easing.inOut(Easing.ease) })),
      -1,
      false,
    );
    return () => cancelAnimation(t);
  }, [t]);

  return (
    <View style={[styles.row, { gap: SIZES[size].gap }, style]} pointerEvents="none">
      {dotColors.map((c, i) => (
        <Dot key={`dot-${i}-${c}`} t={t} index={i} color={c} size={size} />
      ))}
    </View>
  );
}

function Dot({
  t,
  index,
  color,
  size,
}: {
  t: Animated.SharedValue<number>;
  index: number;
  color: string;
  size: LoaderSize;
}) {
  const { dot, bounce } = SIZES[size];
  // Phase offset: 0, 0.25, 0.5 — same as web's 0s, 0.15s, 0.3s
  // delay over a 0.6s loop.
  const phase = index * 0.25;
  const animatedStyle = useAnimatedStyle(() => {
    // Map (t - phase) into [0, 1) with wraparound, then run it
    // through the keyframe curve: low at 0/0.8/1.0, peak at 0.4.
    const local = (t.value - phase + 1) % 1;
    // Approximation of CSS keyframes {0%, 80%, 100%}→0, {40%}→1.
    // Triangle wave that peaks at local=0.4.
    let lift = 0;
    if (local < 0.4) lift = local / 0.4;
    else if (local < 0.8) lift = (0.8 - local) / 0.4;
    const opacity = 0.4 + 0.6 * lift;
    return {
      transform: [{ translateY: -bounce * lift }],
      opacity,
    };
  });
  return (
    <Animated.View
      style={[
        {
          width: dot,
          height: dot,
          borderRadius: dot / 2,
          backgroundColor: color,
        },
        animatedStyle,
      ]}
    />
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center' },
});
