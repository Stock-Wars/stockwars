import * as ImagePicker from 'expo-image-picker';
import { Pencil } from 'lucide-react-native';
import { useState } from 'react';
import { Alert, Pressable, StyleSheet, View } from 'react-native';
import { useApi } from '../lib/api';
import { colors } from '../lib/theme';
import { Avatar } from './Avatar';
import { StockWarsDots } from './StockWarsDots';

type Props = {
  username: string;
  imageUrl: string | null;
  /** When false, tapping invokes `onLockedTap` instead of the picker. */
  isVip: boolean;
  /** Diameter of the avatar circle. */
  size?: number;
  onUploaded: (url: string) => void;
  onLockedTap: () => void;
};

/**
 * Tap-to-upload avatar with a lime pencil overlay. VIPs get the
 * full picker flow; non-VIPs trigger `onLockedTap` (typically pops
 * VipPromptModal). Used on both the profile hero and the settings
 * VIP customization section so the affordance is identical
 * wherever a user can edit their own picture.
 */
export function EditableAvatar({
  username,
  imageUrl,
  isVip,
  size = 64,
  onUploaded,
  onLockedTap,
}: Props) {
  const api = useApi();
  const [busy, setBusy] = useState(false);
  async function pick() {
    if (!isVip) {
      onLockedTap();
      return;
    }
    if (busy) return;
    const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) {
      Alert.alert('Photo access needed', 'Allow photo access in Settings to upload a profile pic.');
      return;
    }
    const res = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ImagePicker.MediaTypeOptions.Images,
      allowsEditing: true,
      aspect: [1, 1],
      quality: 0.85,
      base64: true,
    });
    if (res.canceled || !res.assets?.[0]) return;
    const asset = res.assets[0];
    if (!asset.base64) return;
    setBusy(true);
    try {
      const dataUrl = `data:image/jpeg;base64,${asset.base64}`;
      const out = await api.uploadProfileImage(dataUrl);
      onUploaded(out.url);
    } catch (err) {
      console.warn('[stockwars] profile image upload failed', err);
      Alert.alert('Upload failed', 'Try again in a moment.');
    } finally {
      setBusy(false);
    }
  }
  const pencilSize = Math.max(20, Math.round(size * 0.34));
  return (
    <Pressable onPress={() => void pick()} hitSlop={8} accessibilityLabel="Change profile picture">
      <Avatar username={username} imageUrl={imageUrl} size={size} />
      <View
        style={[
          styles.pencil,
          {
            width: pencilSize,
            height: pencilSize,
            borderRadius: pencilSize / 2,
            right: -2,
            bottom: -2,
          },
        ]}
      >
        {busy ? (
          <StockWarsDots size="sm" tone="onLime" />
        ) : (
          <Pencil color={colors.background} size={Math.round(pencilSize * 0.5)} strokeWidth={2.5} />
        )}
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  pencil: {
    position: 'absolute',
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
    borderColor: colors.surface,
  },
});
