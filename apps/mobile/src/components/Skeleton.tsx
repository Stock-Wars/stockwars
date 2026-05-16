import { useEffect } from 'react';
import { StyleSheet, type ViewStyle } from 'react-native';
import Animated, {
  Easing,
  cancelAnimation,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withTiming,
} from 'react-native-reanimated';
import { colors, radius as themeRadius } from '../lib/theme';

type RadiusToken = keyof typeof themeRadius;

type Props = {
  width?: number | `${number}%`;
  height?: number;
  radius?: RadiusToken;
  style?: ViewStyle;
};

/**
 * Pulse-animated rectangle for placeholder content. Used while
 * lists / detail pages are loading. Animation is purely opacity — no
 * background shifts (which can ghost on midnight bg).
 */
export function Skeleton({ width = '100%', height = 16, radius = 'sm', style }: Props) {
  const pulse = useSharedValue(0.6);
  useEffect(() => {
    pulse.value = withRepeat(
      withTiming(1, { duration: 900, easing: Easing.inOut(Easing.ease) }),
      -1,
      true,
    );
    return () => cancelAnimation(pulse);
  }, [pulse]);
  const animated = useAnimatedStyle(() => ({ opacity: pulse.value }));
  return (
    <Animated.View
      style={[styles.base, { width, height, borderRadius: themeRadius[radius] }, animated, style]}
    />
  );
}

const styles = StyleSheet.create({
  base: { backgroundColor: colors.surfaceElev },
});
