import { generateStockImageSvg } from '@stockwars/design-tokens';
import { Image, type ImageStyle } from 'expo-image';
import { useMemo } from 'react';
import { StyleSheet, Text, View, type ViewStyle } from 'react-native';
import { SvgXml } from 'react-native-svg';
import { colors, radius as themeRadius } from '../lib/theme';

export type StockImageProps = {
  ticker: string;
  customImageUrl?: string | null;
  customColorPrimary?: string | null;
  customColorAccent?: string | null;
  size?: number;
  rounded?: boolean;
  style?: ViewStyle;
};

/**
 * Mobile port of apps/web's StockImage. Same three-way branch:
 *
 *   - Custom upload URL → expo-image (cached, fast).
 *   - Curated VIP palette (primary + accent) → flat tile with 2-letter
 *     ticker abbreviation in the accent color.
 *   - Default → deterministic geometric SVG tile, identical bytes to
 *     web (both call `generateStockImageSvg` from design-tokens).
 *
 * Server-side validation already gates writes against curated palettes;
 * we don't re-validate here on mobile (web does), trusting the server.
 */
export function StockImage({
  ticker,
  customImageUrl,
  customColorPrimary,
  customColorAccent,
  size = 48,
  rounded = true,
  style,
}: StockImageProps) {
  const cornerStyle = rounded ? { borderRadius: Math.min(themeRadius.md, size / 4) } : null;

  const svgMarkup = useMemo(() => {
    if (customImageUrl) return null;
    if (customColorPrimary && customColorAccent) return null;
    return generateStockImageSvg(ticker, { size, rounded });
  }, [ticker, size, rounded, customImageUrl, customColorPrimary, customColorAccent]);

  if (customImageUrl) {
    const imageStyle: ImageStyle = {
      width: size,
      height: size,
      backgroundColor: colors.surface,
      ...(cornerStyle ?? {}),
    };
    return (
      <Image
        source={{ uri: customImageUrl }}
        style={[imageStyle, style as ImageStyle]}
        contentFit="cover"
        transition={120}
      />
    );
  }

  if (customColorPrimary && customColorAccent) {
    return (
      <View
        style={[
          styles.tile,
          { width: size, height: size, backgroundColor: customColorPrimary },
          cornerStyle,
          style,
        ]}
      >
        <Text
          style={{
            color: customColorAccent,
            fontSize: Math.round(size * 0.36),
            fontWeight: '600',
            fontFamily: 'Menlo',
          }}
        >
          {ticker.slice(0, 2)}
        </Text>
      </View>
    );
  }

  return (
    <View style={[{ width: size, height: size }, cornerStyle, style]}>
      {svgMarkup ? <SvgXml xml={svgMarkup} width={size} height={size} /> : null}
    </View>
  );
}

/**
 * Picked-palette text-color helper — when an image is uploaded AND a
 * curated palette is set, the picked primary tints the display name.
 * Returns null otherwise so callers fall back to default text color.
 */
export function stockNameColor(opts: {
  customImageUrl?: string | null;
  customColorPrimary?: string | null;
  customColorAccent?: string | null;
}): string | null {
  if (!opts.customImageUrl) return null;
  if (!opts.customColorPrimary || !opts.customColorAccent) return null;
  return opts.customColorPrimary;
}

const styles = StyleSheet.create({
  tile: { alignItems: 'center', justifyContent: 'center' },
});
