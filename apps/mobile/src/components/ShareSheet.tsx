import * as Clipboard from 'expo-clipboard';
import * as FileSystem from 'expo-file-system';
import * as Sharing from 'expo-sharing';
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
import { useApi } from '../lib/api';
import { withAlpha } from '../lib/colors';
import { haptics } from '../lib/haptics';
import { colors, radius, spacing } from '../lib/theme';
import {
  InstagramIcon,
  MailIcon,
  MessagesIcon,
  MoreDotsIcon,
  SnapchatIcon,
  TelegramIcon,
  TikTokIcon,
  WhatsAppIcon,
  XIcon,
} from './BrandIcons';
import { TikTokPreviewModal } from './TikTokPreviewModal';

export type ShareSheetMessage = {
  body: string;
  url: string;
  subject?: string;
  /**
   * Optional video-share request. When set, IG / Snap / TikTok
   * targets will ask the server for a 9:16 MP4 of this moment and
   * pre-load it into the iOS share sheet. When the pipeline isn't
   * deployed (or fails) the targets fall back to text-only deep
   * links.
   */
  videoRequest?: {
    context: 'stock' | 'profile' | 'trade_win' | 'leaderboard' | 'clan' | 'badge';
    contextId: string;
  };
  /**
   * Stock context passed through to the TikTok preview modal — the
   * 9:16 mock that shows what the auto-generated MP4 would look
   * like before the real Remotion pipeline ships. Absent for
   * non-stock share contexts (profile, leaderboard, etc.).
   */
  tikTokPreview?: {
    ticker: string;
    displayName: string;
    priceCentiCents: string | bigint;
    change24hBps: number | null;
  };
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
  const api = useApi();
  const [copied, setCopied] = useState(false);
  const [videoSharing, setVideoSharing] = useState(false);
  const [tikTokPreviewOpen, setTikTokPreviewOpen] = useState(false);

  function openTikTokPreview() {
    if (!message.tikTokPreview) return;
    haptics.tap();
    // Close the share sheet first so the preview takes the full
    // screen — iOS doesn't stack transparent overFullScreen modals
    // cleanly when both are open simultaneously.
    onClose();
    setTimeout(() => setTikTokPreviewOpen(true), 220);
  }

  async function copy() {
    try {
      await Clipboard.setStringAsync(message.url);
      haptics.success();
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch (err) {
      console.warn('[stockwars] copy failed', err);
      haptics.error();
    }
  }

  /**
   * Try the platform-native deep link first (opens the installed
   * app with the post pre-composed); if that fails — either because
   * the app isn't installed, the scheme isn't declared in
   * Info.plist's LSApplicationQueriesSchemes, or
   * `Linking.canOpenURL` throws on the simulator — fall back to the
   * public web intent URL. Web intents ALWAYS work, so the user
   * never lands on an unresponsive share button.
   */
  async function openShareLink(deepLink: string | null, webUrl: string) {
    if (deepLink) {
      try {
        const can = await Linking.canOpenURL(deepLink);
        if (can) {
          await Linking.openURL(deepLink);
          onClose();
          return;
        }
      } catch (err) {
        console.warn('[stockwars] deep-link open failed, falling back to web', err);
      }
    }
    try {
      await Linking.openURL(webUrl);
      onClose();
    } catch (err) {
      console.warn('[stockwars] web share open failed', err);
      await openNative();
    }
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

  /**
   * Download the auto-generated share asset for the current target.
   * `format` selects between the 1200×630 landscape OG (used by
   * iMessage / X / WhatsApp DMs — same aspect those platforms
   * already render from the URL preview) and the 1080×1920 portrait
   * asset (used by TikTok posts / IG Stories / Snap Stories so the
   * file fills the platform's vertical viewport).
   */
  async function fetchShareAsset(format: 'landscape' | 'portrait' = 'landscape') {
    if (!message.videoRequest) return null;
    try {
      const result = await api.getShareVideo({ ...message.videoRequest, format });
      if (result.kind !== 'ready') return null;
      const match = result.url.match(/\.(mp4|png|jpe?g)(?:\?|$)/i);
      const ext = (match?.[1] ?? 'png').toLowerCase().replace('jpeg', 'jpg');
      const mimeType = ext === 'mp4' ? 'video/mp4' : ext === 'jpg' ? 'image/jpeg' : 'image/png';
      const uti = ext === 'mp4' ? 'public.mpeg-4' : 'public.image';
      // Per-format filename so a single session that hits both
      // landscape and portrait shares doesn't clobber the previous
      // cache file mid-download.
      const local = `${FileSystem.cacheDirectory ?? ''}stockwars-share-${format}.${ext}`;
      const dl = await FileSystem.downloadAsync(result.url, local);
      if (dl.status !== 200) return null;
      return { uri: dl.uri, mimeType, uti };
    } catch (err) {
      console.warn('[stockwars] share-asset fetch failed', err);
      return null;
    }
  }

  /**
   * "Send"-style share (IG DM, Snap chat, TikTok post). Best case:
   * the auto-generated share card is ready, we hand it to the iOS
   * share sheet, and iOS routes it into the destination app's
   * compose flow with the image pre-attached.
   *
   * Fallback when no asset is available (most common today, before
   * the Remotion pipeline is deployed): IG / Snap / TikTok don't
   * accept text-only shares the way Twitter or WhatsApp do, so the
   * old code's plain `tiktok://` deep-link just opened the TikTok
   * home screen and the user assumed the button was broken. The
   * new fallback copies the link to the clipboard, opens the app
   * (deep link first, web URL second), and surfaces a toast telling
   * the user the link is ready to paste. That makes the action
   * actually useful instead of dropping them into a context-less app.
   */
  async function shareAssetToSheet(
    deepLinkFallback: string,
    webFallback: string,
    label: string,
    format: 'landscape' | 'portrait' = 'landscape',
  ) {
    if (videoSharing) return;
    setVideoSharing(true);
    try {
      const asset = await fetchShareAsset(format);
      if (asset && (await Sharing.isAvailableAsync())) {
        await Sharing.shareAsync(asset.uri, {
          mimeType: asset.mimeType,
          dialogTitle: `Share to ${label}`,
          UTI: asset.uti,
        });
        onClose();
        return;
      }
      await copyLinkAndOpen(deepLinkFallback, webFallback, label);
    } finally {
      setVideoSharing(false);
    }
  }

  /**
   * Copy the share URL to the clipboard, open the target app, and
   * tell the user. Used as the fallback for media-only platforms
   * (IG, Snap, TikTok) when there's no auto-generated asset to
   * attach — the user gets one tap to land in the app with the
   * link ready to paste.
   */
  async function copyLinkAndOpen(deepLink: string, webUrl: string, label: string) {
    try {
      await Clipboard.setStringAsync(message.url);
    } catch (err) {
      console.warn('[stockwars] clipboard copy failed', err);
    }
    let opened = false;
    try {
      if (await Linking.canOpenURL(deepLink)) {
        await Linking.openURL(deepLink);
        opened = true;
      }
    } catch (err) {
      console.warn('[stockwars] deep-link open failed', err);
    }
    if (!opened) {
      try {
        await Linking.openURL(webUrl);
        opened = true;
      } catch (err) {
        console.warn('[stockwars] web fallback open failed', err);
      }
    }
    onClose();
    if (opened) {
      Alert.alert(
        `Open ${label}`,
        'Link copied to your clipboard — paste it into a new post, story, or DM.',
      );
    } else {
      Alert.alert('Could not open', `Couldn't launch ${label}. Link is on your clipboard.`);
    }
  }

  /**
   * "Story"-style share for Instagram + Snapchat. Tries the
   * platform's story-composer deep link first (the only way to
   * route a share directly into the Story camera without their
   * proprietary SDK); when the deep link fails — app not
   * installed, scheme not whitelisted, or user has the OS share
   * sheet disabled — falls back to the asset-share flow so the
   * user still gets the card on their device's clipboard / camera
   * roll for manual paste.
   *
   * Note: full IG Stories sticker API requires Meta-issued
   * sourceApplication tokens + UIPasteboard with specific keys.
   * Without those we hand off the bare asset; IG / Snap surface
   * it as a "Use this as a background?" prompt in the composer.
   */
  async function shareStoryToPlatform(deepLink: string, webFallback: string, label: string) {
    if (videoSharing) return;
    setVideoSharing(true);
    try {
      // Always request the portrait (1080×1920) asset for stories —
      // a landscape OG card letterboxes inside the IG / Snap story
      // viewer, which reads as a low-effort share.
      const asset = await fetchShareAsset('portrait');
      if (asset && (await Sharing.isAvailableAsync())) {
        await Sharing.shareAsync(asset.uri, {
          mimeType: asset.mimeType,
          dialogTitle: `Post to ${label} Story`,
          UTI: asset.uti,
        });
        onClose();
        return;
      }
      await copyLinkAndOpen(deepLink, webFallback, `${label} Story`);
    } finally {
      setVideoSharing(false);
    }
  }

  // Per-channel deep-link + public web fallback. Web URLs always
  // work via `Linking.openURL`, so users never tap a dead button
  // even if the X / WhatsApp / etc. app isn't installed.
  const text = message.body;
  const subject = message.subject ?? 'Stock Wars';
  const url = message.url;

  const smsHref = `sms:&body=${encodeURIComponent(text)}`;
  const mailHref = `mailto:?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(text)}`;

  // X / Twitter — use the newer x.com intent URL which preserves
  // the pre-filled text + URL on both the mobile web and the
  // installed app's compose sheet.
  const xDeep = `twitter://post?message=${encodeURIComponent(`${text} ${url}`)}`;
  const xWeb = `https://x.com/intent/post?text=${encodeURIComponent(text)}&url=${encodeURIComponent(url)}`;

  const whatsappDeep = `whatsapp://send?text=${encodeURIComponent(`${text} ${url}`)}`;
  const whatsappWeb = `https://wa.me/?text=${encodeURIComponent(`${text} ${url}`)}`;

  const telegramDeep = `tg://msg?text=${encodeURIComponent(`${text} ${url}`)}`;
  const telegramWeb = `https://t.me/share/url?url=${encodeURIComponent(url)}&text=${encodeURIComponent(text)}`;

  // Video-platform deep links. Instagram + Snapchat have dedicated
  // story-composer schemes; the regular `instagram://` / `snapchat://`
  // schemes just launch the app's home tab. We use BOTH — one
  // button per intent so the user can pick "DM" vs "Story".
  const instagramDeep = 'instagram://app';
  const instagramStoryDeep = 'instagram-stories://share?source_application=stockwars';
  const instagramWeb = 'https://www.instagram.com/';
  const snapchatDeep = 'snapchat://';
  const snapchatStoryDeep = 'snapchat://creativekit/share';
  const snapchatWeb = 'https://www.snapchat.com/';
  const tiktokDeep = 'tiktok://';
  const tiktokWeb = 'https://www.tiktok.com/';

  // Order: Copy (separate pill, above this row), then the social
  // attack surface — Instagram (DM + Story), Snapchat (DM + Story),
  // TikTok, X — followed by the text-first channels (iMessage,
  // Mail, WhatsApp, Telegram), then a More fallback.
  //
  // Each social target downloads the auto-generated share image
  // and hands it to the iOS share sheet so the destination app
  // opens with the card pre-attached. Story-specific buttons try
  // the platform's story-composer deep-link first.
  const targets: Target[] = [
    {
      key: 'instagram',
      label: 'Instagram',
      icon: InstagramIcon,
      tint: '#E1306C',
      filled: true,
      onPress: () => shareAssetToSheet(instagramDeep, instagramWeb, 'Instagram'),
    },
    {
      key: 'instagram-story',
      label: 'IG Story',
      icon: InstagramIcon,
      tint: '#8A3AB9',
      filled: true,
      onPress: () => shareStoryToPlatform(instagramStoryDeep, instagramWeb, 'Instagram'),
    },
    {
      key: 'snapchat',
      label: 'Snapchat',
      icon: SnapchatIcon,
      tint: '#FFFC00',
      filled: true,
      onPress: () => shareAssetToSheet(snapchatDeep, snapchatWeb, 'Snapchat'),
    },
    {
      key: 'snapchat-story',
      label: 'Snap Story',
      icon: SnapchatIcon,
      tint: '#F2B91A',
      filled: true,
      onPress: () => shareStoryToPlatform(snapchatStoryDeep, snapchatWeb, 'Snapchat'),
    },
    {
      key: 'tiktok',
      label: 'TikTok',
      icon: TikTokIcon,
      tint: '#000000',
      filled: true,
      // For stock shares, the TikTok button opens the in-app
      // 9:16 preview of the auto-generated MP4 (the Remotion
      // pipeline output) instead of bouncing through the iOS
      // share sheet. The bounce-share path is preserved as a
      // fallback for non-stock contexts that don't carry preview
      // data (profiles, leaderboards, trade wins).
      onPress: () =>
        message.tikTokPreview
          ? openTikTokPreview()
          : shareAssetToSheet(tiktokDeep, tiktokWeb, 'TikTok', 'portrait'),
    },
    {
      key: 'twitter',
      label: 'X',
      icon: XIcon,
      tint: '#000000',
      filled: true,
      // Try the asset-attached share sheet first (the X iOS share
      // extension prefills the compose window with both image AND
      // text). If the asset isn't ready, fall back to the web
      // intent which at least pre-fills text + URL.
      onPress: () => shareAssetToSheet(xDeep, xWeb, 'X'),
    },
    {
      key: 'messages',
      label: 'Messages',
      icon: MessagesIcon,
      tint: '#1FAD52',
      filled: true,
      onPress: () => openShareLink(smsHref, smsHref),
    },
    {
      key: 'mail',
      label: 'Mail',
      icon: MailIcon,
      tint: '#1A8CFF',
      filled: true,
      onPress: () => openShareLink(mailHref, mailHref),
    },
    {
      key: 'whatsapp',
      label: 'WhatsApp',
      icon: WhatsAppIcon,
      tint: '#25D366',
      filled: true,
      onPress: () => openShareLink(whatsappDeep, whatsappWeb),
    },
    {
      key: 'telegram',
      label: 'Telegram',
      icon: TelegramIcon,
      tint: '#229ED9',
      filled: true,
      onPress: () => openShareLink(telegramDeep, telegramWeb),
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
    <>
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
                <Text style={styles.copyTitle}>
                  {copied ? 'Copied to clipboard!' : 'Copy link'}
                </Text>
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
      {message.tikTokPreview ? (
        <TikTokPreviewModal
          visible={tikTokPreviewOpen}
          onClose={() => setTikTokPreviewOpen(false)}
          ticker={message.tikTokPreview.ticker}
          displayName={message.tikTokPreview.displayName}
          priceCentiCents={message.tikTokPreview.priceCentiCents}
          change24hBps={message.tikTokPreview.change24hBps}
        />
      ) : null}
    </>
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
        onPress={() => {
          haptics.tap();
          setOpen(true);
        }}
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
  // On phones the sheet stretches the full width. On tablet+ we
  // cap to 560 px and center via auto-margin so the sheet reads
  // as a deliberate modal instead of a wall of empty real estate.
  sheet: {
    backgroundColor: colors.background,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    paddingTop: 8,
    paddingHorizontal: spacing.lg,
    gap: spacing.md,
    width: '100%',
    maxWidth: 560,
    alignSelf: 'center',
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
