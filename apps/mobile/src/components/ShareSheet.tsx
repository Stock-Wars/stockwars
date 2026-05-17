import * as Clipboard from 'expo-clipboard';
import { Check, Copy, Share2, X } from 'lucide-react-native';
import { type ComponentType, useState } from 'react';
import {
  Alert,
  Linking,
  Modal,
  Pressable,
  ScrollView,
  Share,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { withAlpha } from '../lib/colors';
import { colors, radius, spacing } from '../lib/theme';
import {
  MailIcon,
  MessagesIcon,
  MoreDotsIcon,
  TelegramIcon,
  WhatsAppIcon,
  XIcon,
} from './BrandIcons';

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

type BrandIconComponent = ComponentType<{ size?: number; color?: string }>;

type Target = {
  key: string;
  label: string;
  icon: BrandIconComponent;
  /** Brand color used both for the icon glyph and the bubble tint.
   *  Real third-party brand colors (iMessage green, Mail blue,
   *  WhatsApp green, etc.) so the row reads as recognizable
   *  channels even on a simulator. */
  tint: string;
  /** When true the icon glyph is filled white over a solid-tint
   *  circle. When false the glyph keeps the tint color and the
   *  background is the alpha-mixed version. */
  filled?: boolean;
  onPress: () => void | Promise<void>;
};

/**
 * Share sheet, redesigned. Previously: a 3×2 grid of huge identical
 * tiles that ate half the screen and read as a wall of square
 * buttons. Now: a horizontally scrollable row of compact circular
 * targets, each with its own brand-tinted icon, plus a separate
 * Copy-link pill at the top for the most common action.
 *
 * Why scrollable: it's the iOS Messages share-affordance pattern,
 * and it cleanly handles adding more targets later without
 * wrapping or pushing the cancel button off-screen.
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
        { message: message.body, url: message.url, title: message.subject ?? 'Stock Wars' },
        { subject: message.subject ?? 'Stock Wars', dialogTitle: 'Share to' },
      );
      onClose();
    } catch (err) {
      if (err instanceof Error && err.message.includes('cancel')) return;
      console.warn('[stockwars] share failed', err);
      Alert.alert('Could not share', 'Try copying the link instead.');
    }
  }

  // URL schemes per channel. iMessage prefills via `sms:&body=`,
  // Mail via `mailto:?subject=&body=`, Twitter via the deep-link
  // intent. Each scheme falls back to the OS share sheet if the
  // app isn't installed.
  const smsHref = `sms:&body=${encodeURIComponent(message.body)}`;
  const mailHref = `mailto:?subject=${encodeURIComponent(message.subject ?? 'Stock Wars')}&body=${encodeURIComponent(message.body)}`;
  const twitterHref = `twitter://post?message=${encodeURIComponent(message.body)}`;
  const whatsappHref = `whatsapp://send?text=${encodeURIComponent(message.body)}`;
  const telegramHref = `tg://msg?text=${encodeURIComponent(message.body)}`;

  const targets: Target[] = [
    {
      key: 'messages',
      label: 'Messages',
      icon: MessagesIcon,
      tint: '#1FAD52',
      filled: true,
      onPress: () => openScheme(smsHref),
    },
    {
      key: 'mail',
      label: 'Mail',
      icon: MailIcon,
      tint: '#1A8CFF',
      filled: true,
      onPress: () => openScheme(mailHref),
    },
    {
      key: 'twitter',
      label: 'X',
      icon: XIcon,
      tint: '#000000',
      filled: true,
      onPress: () => openScheme(twitterHref),
    },
    {
      key: 'whatsapp',
      label: 'WhatsApp',
      icon: WhatsAppIcon,
      tint: '#25D366',
      filled: true,
      onPress: () => openScheme(whatsappHref),
    },
    {
      key: 'telegram',
      label: 'Telegram',
      icon: TelegramIcon,
      tint: '#229ED9',
      filled: true,
      onPress: () => openScheme(telegramHref),
    },
    {
      key: 'more',
      label: 'More',
      icon: MoreDotsIcon,
      tint: colors.textSecondary,
      filled: false,
      onPress: openNative,
    },
  ];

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
          <View style={styles.dragHandle} />

          <View style={styles.header}>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={styles.title}>Share</Text>
              <Text style={styles.urlPreview} numberOfLines={1}>
                {message.url.replace(/^https?:\/\//, '')}
              </Text>
            </View>
            <Pressable
              onPress={onClose}
              hitSlop={10}
              style={styles.closeBtn}
              accessibilityLabel="Close"
            >
              <X color={colors.textPrimary} size={18} strokeWidth={2.25} />
            </Pressable>
          </View>

          {/* Copy-link pill — the most common action gets the widest
              tap zone and its own row. */}
          <Pressable
            onPress={copy}
            style={({ pressed }) => [
              styles.copyPill,
              copied ? styles.copyPillSuccess : null,
              pressed && !copied ? styles.copyPillPressed : null,
            ]}
          >
            <View style={[styles.copyIcon, copied ? styles.copyIconDone : null]}>
              {copied ? (
                <Check color={colors.background} size={16} strokeWidth={2.5} />
              ) : (
                <Copy color={colors.textPrimary} size={16} strokeWidth={2.25} />
              )}
            </View>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={styles.copyTitle}>{copied ? 'Copied to clipboard!' : 'Copy link'}</Text>
              {!copied ? <Text style={styles.copySub}>Share the URL anywhere.</Text> : null}
            </View>
          </Pressable>

          {/* Channel targets — horizontally scrollable row. Same
              affordance pattern as iOS Messages. */}
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.targetsRow}
          >
            {targets.map((t) => {
              const filled = t.filled !== false;
              return (
                <Pressable
                  key={t.key}
                  onPress={t.onPress}
                  style={({ pressed }) => [styles.target, pressed ? styles.targetPressed : null]}
                  accessibilityRole="button"
                  accessibilityLabel={t.label}
                >
                  <View
                    style={[
                      styles.targetIcon,
                      filled
                        ? { backgroundColor: t.tint, borderColor: t.tint }
                        : {
                            backgroundColor: withAlpha(t.tint, 0.15),
                            borderColor: withAlpha(t.tint, 0.4),
                          },
                    ]}
                  >
                    <t.icon color={filled ? '#FFFFFF' : t.tint} size={26} />
                  </View>
                  <Text style={styles.targetLabel}>{t.label}</Text>
                </Pressable>
              );
            })}
          </ScrollView>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

/** Pill or chip trigger that manages the sheet open state. */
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
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    paddingTop: 8,
    paddingHorizontal: spacing.lg,
    gap: spacing.md,
  },

  dragHandle: {
    width: 40,
    height: 4,
    borderRadius: 2,
    backgroundColor: colors.border,
    alignSelf: 'center',
    marginBottom: spacing.sm,
  },

  header: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  title: { color: colors.textPrimary, fontSize: 22, fontWeight: '800' },
  urlPreview: {
    fontFamily: 'Menlo',
    fontSize: 12,
    color: colors.textSecondary,
    marginTop: 4,
  },
  closeBtn: {
    width: 32,
    height: 32,
    borderRadius: radius.full,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },

  copyPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.md,
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    minHeight: 60,
  },
  copyPillPressed: { borderColor: withAlpha(colors.primary, 0.5) },
  copyPillSuccess: { backgroundColor: withAlpha(colors.primary, 0.1), borderColor: colors.primary },
  copyIcon: {
    width: 36,
    height: 36,
    borderRadius: radius.full,
    backgroundColor: colors.surfaceElev,
    alignItems: 'center',
    justifyContent: 'center',
  },
  copyIconDone: { backgroundColor: colors.primary },
  copyTitle: { color: colors.textPrimary, fontSize: 14, fontWeight: '700' },
  copySub: { color: colors.textSecondary, fontSize: 12, marginTop: 2 },

  targetsRow: { gap: spacing.md, paddingVertical: spacing.sm, paddingHorizontal: 2 },
  target: { alignItems: 'center', gap: 6, width: 64 },
  targetPressed: { opacity: 0.7, transform: [{ scale: 0.96 }] },
  targetIcon: {
    width: 56,
    height: 56,
    borderRadius: radius.full,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  targetLabel: { color: colors.textPrimary, fontSize: 11, fontWeight: '600' },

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
