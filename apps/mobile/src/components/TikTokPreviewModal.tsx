import { formatPrice } from '@stockwars/api-client';
import { TrendingDown, TrendingUp, X } from 'lucide-react-native';
import { useEffect, useMemo } from 'react';
import { Dimensions, Modal, Pressable, StyleSheet, Text, View, type ViewStyle } from 'react-native';
import Animated, {
  Easing,
  cancelAnimation,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withRepeat,
  withTiming,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { withAlpha } from '../lib/colors';
import { haptics } from '../lib/haptics';
import { colors, spacing } from '../lib/theme';
import { StockWarsLogo } from './StockWarsLogo';

type Props = {
  visible: boolean;
  onClose: () => void;
  ticker: string;
  displayName: string;
  priceCentiCents: string | bigint;
  change24hBps: number | null;
};

/**
 * In-app preview of the auto-generated TikTok video. Renders a 9:16
 * portrait mock with the same beats the real Remotion composition
 * will animate when the server pipeline ships:
 *
 *   1. Stock Wars wordmark fades in from the top.
 *   2. $TICKER pops in, scales from 0.85 → 1.0.
 *   3. Stock display name slides up beneath.
 *   4. A stylized candle row sweeps across with a price line.
 *   5. Price + 24h change land at the bottom with a tinted pill.
 *   6. Loops every 6 s so the user gets a sense of motion before
 *      the real MP4 exists.
 *
 * Tapping the X dismisses the modal — no share is performed. This
 * intentionally replaces the iOS share-sheet hand-off for TikTok
 * until the Remotion render pipeline is deployed; today the
 * `tiktok://` deep link just opens the app's home with no
 * compose context, so a "here's what it would look like" preview
 * is honest about where the feature stands.
 */
export function TikTokPreviewModal({
  visible,
  onClose,
  ticker,
  displayName,
  priceCentiCents,
  change24hBps,
}: Props) {
  const insets = useSafeAreaInsets();
  const screen = Dimensions.get('window');
  const aspect = 9 / 16;
  // Cap the preview at a sensible portrait box centered on screen.
  // Width is the limiter on phones; on iPad/landscape the height
  // limiter kicks in so the box doesn't overflow the viewport.
  const maxW = screen.width - spacing.xl * 2;
  const maxH = screen.height - insets.top - insets.bottom - 100;
  const w = Math.min(maxW, maxH * aspect);
  const h = w / aspect;

  // Loop progress — drives all the time-based animations below.
  // Range 0..1, repeats every cycle.
  const t = useSharedValue(0);

  useEffect(() => {
    if (visible) {
      t.value = 0;
      t.value = withRepeat(withTiming(1, { duration: 6000, easing: Easing.linear }), -1, false);
    } else {
      cancelAnimation(t);
      t.value = 0;
    }
    return () => {
      cancelAnimation(t);
    };
  }, [visible, t]);

  const change = change24hBps ?? 0;
  const positive = change > 0;
  const negative = change < 0;
  const changeColor = positive ? colors.success : negative ? colors.danger : colors.textSecondary;
  const priceLabel = useMemo(() => formatPrice(priceCentiCents), [priceCentiCents]);

  // Wordmark — fade + slide down 0–0.15
  const wordmarkStyle = useAnimatedStyle(() => {
    const p = clamp((t.value - 0) / 0.15);
    return {
      opacity: p,
      transform: [{ translateY: -20 * (1 - p) }],
    };
  });

  // Ticker hero — pop 0.1–0.3 (scale 0.85 → 1.0 with overshoot ramp)
  const tickerStyle = useAnimatedStyle(() => {
    const p = clamp((t.value - 0.1) / 0.2);
    const eased = easeOutBack(p);
    return {
      opacity: clamp(p * 1.5),
      transform: [{ scale: 0.85 + eased * 0.15 }],
    };
  });

  // Display name — slide up 0.25–0.4
  const nameStyle = useAnimatedStyle(() => {
    const p = clamp((t.value - 0.25) / 0.15);
    return {
      opacity: p,
      transform: [{ translateY: 16 * (1 - p) }],
    };
  });

  // Candle row — each candle stretches up from baseline in sequence
  // We render 10 candles and offset their starts so they stagger
  // across 0.4–0.7.
  const candleProgress = useAnimatedStyle(() => {
    const p = clamp((t.value - 0.4) / 0.3);
    return { opacity: p };
  });

  // Price + change pill — settle in 0.7–0.85
  const priceStyle = useAnimatedStyle(() => {
    const p = clamp((t.value - 0.7) / 0.15);
    return {
      opacity: p,
      transform: [{ translateY: 20 * (1 - p) }],
    };
  });

  // CTA — slow fade in 0.85–1.0, with a subtle pulse held at end
  const ctaStyle = useAnimatedStyle(() => {
    const p = clamp((t.value - 0.85) / 0.15);
    return { opacity: p };
  });

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={onClose}
      presentationStyle="overFullScreen"
    >
      <View style={styles.backdrop}>
        <Pressable
          onPress={() => {
            haptics.light();
            onClose();
          }}
          hitSlop={10}
          style={[styles.closeBtn, { top: insets.top + spacing.sm }]}
          accessibilityRole="button"
          accessibilityLabel="Close preview"
        >
          <X color={colors.textPrimary} size={22} strokeWidth={2.5} />
        </Pressable>

        <Text style={[styles.previewLabel, { top: insets.top + spacing.md + 4 }]}>
          TikTok preview · auto-generated
        </Text>

        <View style={[styles.frame, { width: w, height: h }]}>
          {/* Background — subtle vertical gradient look via two
              overlapping tinted layers. Keeping it static keeps the
              eye on the animated foreground. */}
          <View style={styles.bg} />
          <View style={styles.bgGlow} />

          <Animated.View style={[styles.wordmarkWrap, wordmarkStyle]}>
            <StockWarsLogo layout="inline" size="md" />
          </Animated.View>

          <View style={styles.center}>
            <Animated.Text style={[styles.tickerText, tickerStyle]}>${ticker}</Animated.Text>
            <Animated.Text style={[styles.displayName, nameStyle]} numberOfLines={2}>
              {displayName}
            </Animated.Text>
          </View>

          <Animated.View style={[styles.candleRow, candleProgress]}>
            <CandleRow positive={positive} />
          </Animated.View>

          <Animated.View style={[styles.priceBlock, priceStyle]}>
            <Text style={styles.priceLabel}>PRICE</Text>
            <Text style={styles.priceValue}>{priceLabel}</Text>
            <View
              style={[
                styles.changePill,
                {
                  backgroundColor: withAlpha(changeColor, 0.18),
                  borderColor: withAlpha(changeColor, 0.6),
                },
              ]}
            >
              {positive ? (
                <TrendingUp color={changeColor} size={14} strokeWidth={2.5} />
              ) : negative ? (
                <TrendingDown color={changeColor} size={14} strokeWidth={2.5} />
              ) : null}
              <Text style={[styles.changeText, { color: changeColor }]}>
                {positive ? '+' : negative ? '−' : ''}
                {(Math.abs(change) / 100).toFixed(2)}%
              </Text>
              <Text style={styles.changeWindow}>24h</Text>
            </View>
          </Animated.View>

          <Animated.View style={[styles.cta, ctaStyle]}>
            <Text style={styles.ctaTitle}>Trade ${ticker}</Text>
            <Text style={styles.ctaSub}>stockwars.app</Text>
          </Animated.View>
        </View>

        <Text style={styles.footer}>
          Real MP4 export ships when the Remotion render pipeline is live. This is what your
          followers will see.
        </Text>
      </View>
    </Modal>
  );
}

/**
 * Stylized candle row — 14 candles with random-but-deterministic
 * heights so the visual reads as a real chart silhouette. Direction
 * follows the stock's actual 24h move so a green stock gets a
 * climbing series and a red stock gets a falling one.
 */
function CandleRow({ positive }: { positive: boolean }) {
  const candles = useMemo(() => {
    const N = 14;
    return Array.from({ length: N }, (_, i) => {
      // Pseudo-random heights with a trend baked in. Seeded by i so
      // re-renders stay stable, but visually mixed enough to read as
      // a real chart.
      const trend = positive ? i / N : 1 - i / N;
      const noise = ((i * 9301 + 49297) % 233280) / 233280;
      const h = 0.35 + trend * 0.5 + noise * 0.15;
      const up = noise > 0.45;
      return { h, up };
    });
  }, [positive]);
  return (
    <View style={styles.candleInner}>
      {candles.map((c, i) => (
        <View
          key={`candle-${i}-${c.h.toFixed(3)}`}
          style={[
            styles.candle,
            {
              height: `${Math.min(100, Math.max(8, c.h * 100))}%`,
              backgroundColor: c.up ? colors.success : colors.danger,
            } as ViewStyle,
          ]}
        />
      ))}
    </View>
  );
}

function clamp(x: number): number {
  'worklet';
  if (x < 0) return 0;
  if (x > 1) return 1;
  return x;
}

function easeOutBack(x: number): number {
  'worklet';
  const c1 = 1.70158;
  const c3 = c1 + 1;
  return 1 + c3 * (x - 1) ** 3 + c1 * (x - 1) ** 2;
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.92)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  closeBtn: {
    position: 'absolute',
    right: spacing.lg,
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 10,
  },
  previewLabel: {
    position: 'absolute',
    left: spacing.lg,
    fontFamily: 'Menlo',
    fontSize: 11,
    color: colors.textSecondary,
    letterSpacing: 0.6,
    textTransform: 'uppercase',
    zIndex: 10,
  },
  footer: {
    position: 'absolute',
    bottom: spacing['2xl'],
    left: spacing.xl,
    right: spacing.xl,
    textAlign: 'center',
    color: colors.textSecondary,
    fontSize: 11,
    lineHeight: 16,
  },

  frame: {
    backgroundColor: colors.background,
    borderRadius: 18,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: colors.border,
    position: 'relative',
  },
  bg: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: colors.background,
  },
  bgGlow: {
    position: 'absolute',
    left: -60,
    right: -60,
    top: '20%',
    height: '60%',
    backgroundColor: withAlpha(colors.primary, 0.06),
    borderRadius: 9999,
  },

  wordmarkWrap: {
    position: 'absolute',
    top: 24,
    left: 0,
    right: 0,
    alignItems: 'center',
  },

  center: {
    position: 'absolute',
    top: '22%',
    left: 0,
    right: 0,
    alignItems: 'center',
    paddingHorizontal: spacing.lg,
    gap: 12,
  },
  tickerText: {
    color: colors.primary,
    fontFamily: 'Menlo',
    fontWeight: '900',
    fontSize: 72,
    letterSpacing: -2,
    textShadowColor: withAlpha(colors.primary, 0.5),
    textShadowOffset: { width: 0, height: 0 },
    textShadowRadius: 16,
  },
  displayName: {
    color: colors.textPrimary,
    fontSize: 22,
    fontWeight: '700',
    textAlign: 'center',
    letterSpacing: -0.3,
  },

  candleRow: {
    position: 'absolute',
    top: '50%',
    left: 0,
    right: 0,
    height: 100,
    paddingHorizontal: spacing.lg,
  },
  candleInner: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    height: '100%',
    gap: 4,
  },
  candle: {
    flex: 1,
    borderRadius: 2,
    minHeight: 6,
  },

  priceBlock: {
    position: 'absolute',
    bottom: '15%',
    left: 0,
    right: 0,
    alignItems: 'center',
    gap: 6,
  },
  priceLabel: {
    fontFamily: 'Menlo',
    fontSize: 11,
    letterSpacing: 0.6,
    textTransform: 'uppercase',
    color: colors.textSecondary,
    fontWeight: '700',
  },
  priceValue: {
    color: colors.primary,
    fontFamily: 'Menlo',
    fontSize: 36,
    fontWeight: '800',
    letterSpacing: -0.8,
  },
  changePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderRadius: 9999,
    borderWidth: 1.5,
    marginTop: 4,
  },
  changeText: { fontFamily: 'Menlo', fontSize: 16, fontWeight: '800' },
  changeWindow: {
    fontFamily: 'Menlo',
    fontSize: 10,
    color: colors.textSecondary,
    marginLeft: 4,
    letterSpacing: 0.6,
  },

  cta: {
    position: 'absolute',
    bottom: 24,
    left: 0,
    right: 0,
    alignItems: 'center',
  },
  ctaTitle: {
    color: colors.textPrimary,
    fontSize: 16,
    fontWeight: '700',
    letterSpacing: -0.2,
  },
  ctaSub: {
    color: colors.primary,
    fontFamily: 'Menlo',
    fontSize: 12,
    fontWeight: '700',
    letterSpacing: 0.6,
    marginTop: 2,
    textTransform: 'lowercase',
  },
});
