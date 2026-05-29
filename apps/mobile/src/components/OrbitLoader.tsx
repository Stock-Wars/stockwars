import { useEffect } from 'react';
import { StyleSheet, View, type ViewStyle } from 'react-native';
import Animated, {
  Easing,
  cancelAnimation,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withTiming,
} from 'react-native-reanimated';
import { colors } from '../lib/theme';
import { StockWarsLogo } from './StockWarsLogo';

/**
 * Stock Wars orbit loader — React Native port of
 * apps/web/src/components/orbit-loader.tsx.
 *
 * Two staggered rings of candles (lime solid + pink hollow) circling
 * a 3D-perspective orbit at 0.55s/loop. Each ring has five candles
 * spaced by a small phase offset to form a fading comet tail.
 *
 * The CSS keyframe in web composes (right-to-left):
 *   rotateZ(t) translateX(58) rotateZ(-t) rotateX(-72)
 * around a parent that's already `perspective(700) rotateX(72)`.
 * RN applies transform arrays in matrix-multiply order — same as
 * CSS — so we mirror the sequence exactly. The double rotateZ
 * keeps each candle's body upright as it travels the ring.
 */

const RADIUS = 58;
const CANDLE_W = 22;
const CANDLE_H = 66;
const TILT_DEG = 72;

const TRAILS = [
  { offsetDeg: 0, opacity: 1 }, // head
  { offsetDeg: -14.4, opacity: 0.62 }, // t1
  { offsetDeg: -26.2, opacity: 0.38 }, // t2
  { offsetDeg: -39, opacity: 0.2 }, // t3
  { offsetDeg: -52, opacity: 0.09 }, // t4
] as const;

type Props = {
  /** Natural orbit size is 180×180; `scale` shrinks the whole rig
   *  uniformly. 0.18 ≈ 32px (button-inline). */
  scale?: number;
};

export function OrbitLoader({ scale = 1 }: Props) {
  const progress = useSharedValue(0);

  useEffect(() => {
    progress.value = withRepeat(withTiming(1, { duration: 550, easing: Easing.linear }), -1, false);
    return () => cancelAnimation(progress);
  }, [progress]);

  const dimension = 180 * scale;

  return (
    <View
      style={[styles.outer, { width: dimension, height: dimension }]}
      pointerEvents="none"
      accessibilityLabel="Loading"
      accessibilityRole="image"
    >
      <View style={[styles.orbit, { transform: [{ scale }] }]}>
        {TRAILS.map((trail) => (
          <OrbitCandle
            key={`g${trail.offsetDeg}`}
            tone="lime"
            ringOffset={0}
            trailOffset={trail.offsetDeg}
            opacity={trail.opacity}
            progress={progress}
          />
        ))}
        {TRAILS.map((trail) => (
          <OrbitCandle
            key={`p${trail.offsetDeg}`}
            tone="pink"
            ringOffset={180}
            trailOffset={trail.offsetDeg}
            opacity={trail.opacity}
            progress={progress}
          />
        ))}
      </View>
    </View>
  );
}

function OrbitCandle({
  tone,
  ringOffset,
  trailOffset,
  opacity,
  progress,
}: {
  tone: 'lime' | 'pink';
  ringOffset: number;
  trailOffset: number;
  opacity: number;
  progress: Animated.SharedValue<number>;
}) {
  const animatedStyle = useAnimatedStyle(() => {
    // Position around the ring. `progress` sweeps 0 → 1 over 0.55s
    // and maps to 0 → 360°; ringOffset shifts the pink ring 180° out
    // of phase with the green; trailOffset stacks each trail candle
    // a few degrees behind its head. Each candle gets the FULL
    // transform pipeline (perspective + tilt + spin) because RN
    // doesn't propagate `transform-style: preserve-3d` from a parent
    // the way CSS does — putting perspective on the parent would
    // squash the children flat.
    const angle = progress.value * 360 + ringOffset + trailOffset;
    return {
      opacity,
      transform: [
        { perspective: 700 },
        { rotateX: `${TILT_DEG}deg` },
        { rotateZ: `${angle}deg` },
        { translateX: RADIUS },
        { rotateZ: `${-angle}deg` },
        { rotateX: `${-TILT_DEG}deg` },
      ],
    };
  }, [opacity, ringOffset, trailOffset]);

  const fill = tone === 'lime' ? '#C8F352' : '#FF4D78';
  const isHollow = tone === 'pink';

  return (
    <Animated.View style={[styles.candle, animatedStyle]}>
      {/* upper wick */}
      <View style={[styles.wick, styles.wickTop, { backgroundColor: fill }]} />
      {/* body — solid lime, outlined pink (same fill rules as web) */}
      <View
        style={[
          styles.body,
          isHollow
            ? { backgroundColor: 'transparent', borderColor: fill, borderWidth: 4 }
            : { backgroundColor: fill },
        ]}
      />
      {/* lower wick */}
      <View style={[styles.wick, styles.wickBottom, { backgroundColor: fill }]} />
    </Animated.View>
  );
}

/**
 * Full-screen variant — centered on a brand-midnight surface with
 * nothing else on screen. Use for every "page is loading in" state:
 * when there's no data yet to show alongside the loader, the orbit
 * is the only thing visible.
 */
export function OrbitLoaderScreen({ style }: { style?: ViewStyle } = {}) {
  return (
    <View
      style={[styles.fullscreen, style]}
      accessibilityLabel="Loading"
      accessibilityLiveRegion="polite"
    >
      <StockWarsLogo layout="splash" size="xl" />
    </View>
  );
}

/**
 * Button-scale loader. ~32px diameter. Drop in where an
 * ActivityIndicator used to live inside a submit button or a
 * pagination footer.
 */
export function OrbitLoaderMini({ style }: { style?: ViewStyle } = {}) {
  return (
    <View
      style={[styles.mini, style]}
      pointerEvents="none"
      accessibilityLabel="Loading"
      accessibilityRole="image"
    >
      <OrbitLoader scale={0.18} />
    </View>
  );
}

const styles = StyleSheet.create({
  outer: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  orbit: {
    position: 'relative',
    width: 180,
    height: 180,
    alignItems: 'center',
    justifyContent: 'center',
  },
  candle: {
    position: 'absolute',
    top: 180 / 2 - CANDLE_H / 2,
    left: 180 / 2 - CANDLE_W / 2,
    width: CANDLE_W,
    height: CANDLE_H,
  },
  wick: {
    position: 'absolute',
    left: CANDLE_W / 2 - 2.5,
    width: 5,
    height: 11,
    borderRadius: 3,
  },
  wickTop: { top: 0 },
  wickBottom: { bottom: 0 },
  body: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: 11,
    bottom: 11,
    borderRadius: 5,
  },
  fullscreen: {
    flex: 1,
    backgroundColor: colors.background,
    alignItems: 'center',
    justifyContent: 'center',
  },
  mini: {
    width: 32,
    height: 32,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
