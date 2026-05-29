import { Image, type ImageStyle } from 'expo-image';
import { useState } from 'react';
import { Modal, Pressable, StyleSheet, Text, View, type ViewStyle } from 'react-native';
import { colors, radius } from '../lib/theme';
import { StyledUsername } from './StyledUsername';

type Props = {
  username: string | null | undefined;
  imageUrl?: string | null;
  size?: number;
  style?: ViewStyle;
  /** Mute the lime ring around the avatar (used inside header chrome
   *  where a tinted ring would over-emphasize). */
  bare?: boolean;
  /** Tap the avatar to expand it to a full-screen lightbox. Default
   *  is `false` so the surrounding Pressable (header → /profile,
   *  comment row → /u/<username>, leaderboard row → user page)
   *  receives the tap. Enable explicitly on surfaces where the
   *  avatar is the focal element — currently just the public
   *  profile hero (`/u/<username>`). */
  expandable?: boolean;
  /** VIP cosmetics for the lightbox caption. When provided, the
   *  caption renders `@username` with the user's picked color +
   *  sparkly FX so the styled handle reads even inside the
   *  zoomed-pfp surface. */
  cosmetics?: { vipUsernameColor: string | null } | null;
};

/**
 * Round profile avatar. Shows the uploaded VIP profile image when
 * present, otherwise a lime initial on a surface tile. Tapping
 * the avatar opens a full-screen lightbox so the image can be
 * inspected at full resolution; the lightbox dismisses on backdrop
 * tap.
 */
export function Avatar({
  username,
  imageUrl,
  size = 32,
  style,
  bare = false,
  expandable = false,
  cosmetics,
}: Props) {
  const [expanded, setExpanded] = useState(false);
  const initial = (username?.[0] ?? '?').toUpperCase();

  const body = imageUrl ? (
    <Image
      source={{ uri: imageUrl }}
      style={[
        {
          width: size,
          height: size,
          borderRadius: radius.full,
          backgroundColor: colors.surface,
          borderWidth: bare ? 0 : 1,
          borderColor: colors.border,
        } as ImageStyle,
        style as ImageStyle,
      ]}
      contentFit="cover"
      transition={100}
    />
  ) : (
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

  if (!expandable) return body;

  return (
    <>
      <Pressable
        onPress={() => setExpanded(true)}
        hitSlop={4}
        accessibilityLabel={username ? `View @${username}'s avatar` : 'View avatar'}
      >
        {body}
      </Pressable>
      <Modal
        visible={expanded}
        transparent
        animationType="fade"
        onRequestClose={() => setExpanded(false)}
        presentationStyle="overFullScreen"
      >
        <Pressable style={styles.lightbox} onPress={() => setExpanded(false)}>
          {imageUrl ? (
            <Image source={{ uri: imageUrl }} style={styles.lightboxImage} contentFit="contain" />
          ) : (
            <View style={styles.lightboxFallback}>
              <Text style={styles.lightboxInitial}>{initial}</Text>
            </View>
          )}
          {username ? (
            <StyledUsername
              username={username}
              cosmetics={cosmetics ?? null}
              style={styles.lightboxCaption}
            />
          ) : null}
        </Pressable>
      </Modal>
    </>
  );
}

const styles = StyleSheet.create({
  fallback: {
    backgroundColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  text: { color: colors.primary, fontWeight: '700' },
  lightbox: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.92)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 32,
    gap: 24,
  },
  lightboxImage: { width: '100%', aspectRatio: 1, maxWidth: 360, maxHeight: 360 },
  lightboxFallback: {
    width: 240,
    height: 240,
    borderRadius: 120,
    backgroundColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 3,
    borderColor: colors.primary,
  },
  lightboxInitial: { color: colors.primary, fontWeight: '800', fontSize: 100 },
  lightboxCaption: {
    color: colors.textPrimary,
    fontFamily: 'Menlo',
    fontSize: 16,
    fontWeight: '700',
  },
});
