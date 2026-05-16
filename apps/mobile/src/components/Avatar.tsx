import { Image, type ImageStyle } from 'expo-image';
import { StyleSheet, Text, View, type ViewStyle } from 'react-native';
import { colors, radius } from '../lib/theme';

type Props = {
  username: string | null | undefined;
  imageUrl?: string | null;
  size?: number;
  style?: ViewStyle;
  /** Mute the lime ring around the avatar (used inside header chrome
   *  where a tinted ring would over-emphasize). */
  bare?: boolean;
};

/**
 * Round profile avatar. Shows the uploaded VIP profile image when
 * present, otherwise a lime initial on a surface tile. Same fallback
 * order the web uses (StyledUsername.profileImageUrl), so the
 * cross-platform identity reads the same.
 */
export function Avatar({ username, imageUrl, size = 32, style, bare = false }: Props) {
  const initial = (username?.[0] ?? '?').toUpperCase();
  if (imageUrl) {
    const imageStyle: ImageStyle = {
      width: size,
      height: size,
      borderRadius: radius.full,
      backgroundColor: colors.surface,
      borderWidth: bare ? 0 : 1,
      borderColor: colors.border,
    };
    return (
      <Image
        source={{ uri: imageUrl }}
        style={[imageStyle, style as ImageStyle]}
        contentFit="cover"
        transition={100}
      />
    );
  }
  return (
    <View
      style={[
        styles.fallback,
        {
          width: size,
          height: size,
          borderRadius: radius.full,
          borderWidth: bare ? 1 : 2,
          borderColor: bare ? colors.border : colors.primary,
        },
        style,
      ]}
    >
      <Text style={[styles.text, { fontSize: Math.round(size * 0.42) }]}>{initial}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  fallback: {
    backgroundColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  text: { color: colors.primary, fontWeight: '700' },
});
