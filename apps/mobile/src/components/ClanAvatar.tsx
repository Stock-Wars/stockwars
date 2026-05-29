import { Image } from 'expo-image';
import { StyleSheet, Text, View } from 'react-native';
import { withAlpha } from '../lib/colors';
import { colors } from '../lib/theme';

type Props = {
  imageUrl: string | null;
  name: string;
  /** Circle diameter in points. Default 32. */
  size?: number;
};

/**
 * Shared clan glyph. Renders the clan's uploaded image when set,
 * else a lime-tinted initial tile. Used everywhere a clan name
 * appears (clan list rows, leaderboards, clan detail hero, future
 * mentions in trade feeds / activity) so users always associate
 * the name with the image.
 */
export function ClanAvatar({ imageUrl, name, size = 32 }: Props) {
  if (imageUrl) {
    return (
      <Image
        source={{ uri: imageUrl }}
        style={{ width: size, height: size, borderRadius: size / 2 }}
        contentFit="cover"
      />
    );
  }
  const fontSize = Math.max(10, Math.round(size * 0.4));
  return (
    <View style={[styles.fallback, { width: size, height: size, borderRadius: size / 2 }]}>
      <Text style={[styles.initial, { fontSize }]}>{name.slice(0, 1).toUpperCase()}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  fallback: {
    backgroundColor: colors.surfaceElev,
    borderWidth: 1,
    borderColor: withAlpha(colors.primary, 0.4),
    alignItems: 'center',
    justifyContent: 'center',
  },
  initial: { color: colors.primary, fontWeight: '800' },
});
