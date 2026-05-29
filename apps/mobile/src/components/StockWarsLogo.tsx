import { Image, StyleSheet, Text, View, type ViewStyle } from 'react-native';
import Svg, { Path, Rect } from 'react-native-svg';
import { colors } from '../lib/theme';

type Layout = 'inline' | 'splash';

type Props = {
  /** Bigger text + glyph. Defaults to 'lg'. */
  size?: 'sm' | 'md' | 'lg' | 'xl';
  /**
   * 'inline'  → glyph + single lowercase wordmark, on a row. Used in
   *             small contexts (top of admin, settings, etc.).
   * 'splash'  → big glyph stacked over "Stock Wars" with the first
   *             word white and the second lime. Used on the cold-
   *             load auth bootstrap and the brand-splash screen.
   */
  layout?: Layout;
  style?: ViewStyle;
  /** Hide the wordmark and only render the lime glyph. */
  glyphOnly?: boolean;
};

const SIZES: Record<NonNullable<Props['size']>, { glyph: number; text: number; gap: number }> = {
  sm: { glyph: 18, text: 14, gap: 6 },
  md: { glyph: 28, text: 20, gap: 8 },
  lg: { glyph: 40, text: 30, gap: 12 },
  xl: { glyph: 120, text: 48, gap: 28 },
};

// The actual iOS / Android app icon — same PNG that ships in
// `apps/mobile/assets/icon.png` and that the system uses on the
// home screen. We swap the synthesized SVG tile in for THIS image
// on the splash layout so the cold-load brand surface matches
// what the user sees on the Springboard instead of looking like a
// generic "lime square with a glyph" approximation.
const APP_ICON = require('../../assets/icon.png');

/**
 * Brand lockup. Two layouts:
 *
 *   - `inline`: a lime tile with the Stock Wars up-trend glyph + the
 *     lowercase "stockwars" wordmark, on a single row. Used in
 *     small surfaces where the brand wants to read as a horizontal
 *     mark.
 *   - `splash`: a much bigger glyph stacked vertically above
 *     "Stock Wars" with the first word white and the second lime —
 *     used as the cold-load brand surface that paints instantly.
 *     No fonts to load, no images, no animations.
 */
export function StockWarsLogo({ size = 'lg', layout = 'inline', style, glyphOnly = false }: Props) {
  const dims = SIZES[size];

  const glyph = (
    <View
      style={[
        styles.tile,
        { width: dims.glyph, height: dims.glyph, borderRadius: Math.round(dims.glyph * 0.22) },
      ]}
    >
      <Svg width={dims.glyph * 0.7} height={dims.glyph * 0.7} viewBox="0 0 32 32">
        <Rect x={5} y={20} width={5} height={8} fill="#0A0E1A" />
        <Rect x={13} y={14} width={5} height={14} fill="#0A0E1A" />
        <Rect x={21} y={6} width={5} height={22} fill="#0A0E1A" />
        <Path d="M 21 6 L 26 6 L 26 11" stroke="#0A0E1A" strokeWidth={2} fill="none" />
      </Svg>
    </View>
  );

  if (layout === 'splash') {
    return (
      <View style={[styles.splashColumn, { gap: dims.gap }, style]}>
        <Image
          source={APP_ICON}
          style={{
            width: dims.glyph,
            height: dims.glyph,
            borderRadius: Math.round(dims.glyph * 0.22),
          }}
          accessibilityIgnoresInvertColors
        />
        {glyphOnly ? null : (
          <Text style={[styles.splashWordmark, { fontSize: dims.text }]}>
            <Text style={styles.splashWhite}>Stock</Text>
            <Text> </Text>
            <Text style={styles.splashLime}>Wars</Text>
          </Text>
        )}
      </View>
    );
  }

  return (
    <View style={[styles.row, { gap: dims.gap }, style]}>
      {glyph}
      {glyphOnly ? null : <Text style={[styles.wordmark, { fontSize: dims.text }]}>stockwars</Text>}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center' },
  splashColumn: { alignItems: 'center', justifyContent: 'center' },
  tile: {
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  wordmark: {
    fontFamily: 'Menlo',
    color: colors.textPrimary,
    fontWeight: '800',
    letterSpacing: -0.5,
  },
  splashWordmark: {
    fontWeight: '800',
    letterSpacing: -1,
  },
  splashWhite: { color: '#FFFFFF', fontWeight: '800' },
  splashLime: { color: colors.primary, fontWeight: '800' },
});
