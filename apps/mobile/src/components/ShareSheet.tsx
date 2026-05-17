import * as Clipboard from 'expo-clipboard';
import {
  Copy,
  Mail,
  MessageCircle,
  MessageSquare,
  MoreHorizontal,
  Share2,
  X,
} from 'lucide-react-native';
import { useState } from 'react';
import { Alert, Linking, Modal, Pressable, Share, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { withAlpha } from '../lib/colors';
import { colors, radius, spacing } from '../lib/theme';

export type ShareSheetMessage = {
  body: string;
  url: string;
  subject?: string;
};

type Props = {
  visible: boolean;
  message: ShareSheetMessage;
  onClose: () => void;
};

/**
 * Custom share sheet. The plain RN `Share.share` opens the OS share
 * sheet, which on a simulator typically shows only Reminders + a few
 * Apple-default apps — not enough to feel like "share to anywhere".
 * This custom sheet exposes explicit Copy / Messages / Mail /
 * Twitter / Discord targets via native URL schemes (sms:, mailto:,
 * twitter://, discord://) AND keeps a "More options" tile that hands
 * off to the OS share sheet for everything else.
 *
 * URL schemes that aren't installed silently fall back to the OS
 * share sheet, so the user never hits a dead end.
 */
export function ShareSheet({ visible, message, onClose }: Props) {
  const insets = useSafeAreaInsets();
  const [copied, setCopied] = useState(false);

  async function copy() {
    try {
      await Clipboard.setStringAsync(message.url);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch (err) {
      console.warn('[stockwars] copy failed', err);
    }
  }

  async function openScheme(scheme: string, fallbackToNative = true) {
    try {
      const can = await Linking.canOpenURL(scheme);
      if (can) {
        await Linking.openURL(scheme);
        onClose();
        return;
      }
    } catch (err) {
      console.warn('[stockwars] scheme open failed', err);
    }
    if (fallbackToNative) await openNative();
  }

  async function openNative() {
    try {
      await Share.share(
        {
          message: `${message.body}`,
          url: message.url,
          title: message.subject ?? 'Stock Wars',
        },
        { subject: message.subject ?? 'Stock Wars', dialogTitle: 'Share to' },
      );
      onClose();
    } catch (err) {
      if (err instanceof Error && err.message.includes('cancel')) return;
      console.warn('[stockwars] share failed', err);
      Alert.alert('Could not share', 'Try copying the link instead.');
    }
  }

  // URL schemes for one-tap targets.
  const smsBody = encodeURIComponent(`${message.body}`);
  const smsHref = `sms:&body=${smsBody}`;
  const mailHref = `mailto:?subject=${encodeURIComponent(message.subject ?? 'Stock Wars')}&body=${encodeURIComponent(message.body)}`;
  const twitterIntent = `https://twitter.com/intent/tweet?text=${encodeURIComponent(`${message.body}`)}`;
  // Discord doesn't have a "share intent" URL scheme; we fall back to
  // the native share sheet which usually has Discord on a real device.
  const targets = [
    { key: 'copy', label: copied ? 'Copied!' : 'Copy link', icon: Copy, onPress: copy },
    {
      key: 'messages',
      label: 'Messages',
      icon: MessageSquare,
      onPress: () => openScheme(smsHref),
    },
    { key: 'mail', label: 'Mail', icon: Mail, onPress: () => openScheme(mailHref) },
    {
      key: 'twitter',
      label: 'Twitter / X',
      icon: MessageCircle,
      onPress: () => openScheme(`twitter://post?message=${encodeURIComponent(message.body)}`, true),
    },
    {
      key: 'more',
      label: 'More options',
      icon: MoreHorizontal,
      onPress: openNative,
    },
  ] as const;

  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      onRequestClose={onClose}
      presentationStyle="overFullScreen"
    >
      <Pressable style={styles.backdrop} onPress={onClose}>
        <Pressable
          onPress={(e) => e.stopPropagation()}
          style={[styles.sheet, { paddingBottom: insets.bottom + spacing.md }]}
        >
          <View style={styles.header}>
            <View style={styles.dragHandle} />
            <View style={styles.headerRow}>
              <Text style={styles.title}>Share</Text>
              <Pressable
                onPress={onClose}
                hitSlop={10}
                style={styles.closeBtn}
                accessibilityLabel="Close"
              >
                <X color={colors.textPrimary} size={20} strokeWidth={2.25} />
              </Pressable>
            </View>
            <Text style={styles.linkPreview} numberOfLines={1}>
              {message.url}
            </Text>
          </View>

          <View style={styles.grid}>
            {targets.map((t) => (
              <Pressable
                key={t.key}
                onPress={t.onPress}
                style={({ pressed }) => [styles.target, pressed ? styles.targetPressed : null]}
                accessibilityRole="button"
                accessibilityLabel={t.label}
              >
                <View style={styles.targetIcon}>
                  <t.icon color={colors.primary} size={22} strokeWidth={2.25} />
                </View>
                <Text style={styles.targetLabel}>{t.label}</Text>
              </Pressable>
            ))}
          </View>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

/** Standalone share-trigger pill — drop-in for any spot where the
 *  raw ShareButton lived previously. Manages the sheet's open state
 *  internally. */
export function ShareTrigger({
  message,
  variant = 'chip',
}: {
  message: ShareSheetMessage;
  variant?: 'chip' | 'pill';
}) {
  const [open, setOpen] = useState(false);
  const isPill = variant === 'pill';
  return (
    <>
      <Pressable
        onPress={() => setOpen(true)}
        hitSlop={6}
        accessibilityLabel="Share"
        accessibilityRole="button"
        style={({ pressed }) => [
          isPill ? styles.pillTrigger : styles.chipTrigger,
          pressed ? styles.triggerPressed : null,
        ]}
      >
        <Share2 color={colors.textPrimary} size={isPill ? 18 : 14} strokeWidth={2.25} />
        {isPill ? <Text style={styles.pillLabel}>Share</Text> : null}
      </Pressable>
      <ShareSheet visible={open} message={message} onClose={() => setOpen(false)} />
    </>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.55)', justifyContent: 'flex-end' },
  sheet: {
    backgroundColor: colors.background,
    borderTopLeftRadius: radius.xl,
    borderTopRightRadius: radius.xl,
    paddingTop: 8,
    paddingHorizontal: spacing.lg,
  },
  header: {
    gap: spacing.xs,
    paddingBottom: spacing.md,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  dragHandle: {
    width: 40,
    height: 4,
    borderRadius: 2,
    backgroundColor: colors.border,
    alignSelf: 'center',
    marginBottom: spacing.sm,
  },
  headerRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  title: { color: colors.textPrimary, fontSize: 18, fontWeight: '800' },
  closeBtn: { width: 28, height: 28, alignItems: 'center', justifyContent: 'center' },
  linkPreview: {
    fontFamily: 'Menlo',
    fontSize: 12,
    color: colors.textSecondary,
  },

  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    paddingTop: spacing.md,
    gap: spacing.sm,
    justifyContent: 'space-between',
  },
  target: {
    width: '31%',
    aspectRatio: 1,
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.xs,
    paddingHorizontal: spacing.xs,
  },
  targetPressed: { borderColor: withAlpha(colors.primary, 0.5), opacity: 0.92 },
  targetIcon: {
    width: 44,
    height: 44,
    borderRadius: radius.full,
    backgroundColor: withAlpha(colors.primary, 0.12),
    alignItems: 'center',
    justifyContent: 'center',
  },
  targetLabel: { color: colors.textPrimary, fontSize: 12, fontWeight: '700', textAlign: 'center' },

  chipTrigger: {
    width: 32,
    height: 32,
    borderRadius: radius.full,
    backgroundColor: colors.surfaceElev,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pillTrigger: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingHorizontal: spacing.md,
    height: 36,
    borderRadius: radius.full,
    backgroundColor: colors.surfaceElev,
    borderWidth: 1,
    borderColor: colors.border,
  },
  pillLabel: { color: colors.textPrimary, fontWeight: '700', fontSize: 13 },
  triggerPressed: { borderColor: withAlpha(colors.primary, 0.5) },
});
