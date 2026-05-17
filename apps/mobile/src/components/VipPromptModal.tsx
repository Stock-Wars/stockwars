import {
  VIP_INTRO_MONTHS,
  VIP_INTRO_PRICE_USD_MONTHLY,
  VIP_PRICE_USD_ANNUAL,
  VIP_PRICE_USD_MONTHLY,
} from '@stockwars/config';
import {
  BadgeCheck,
  Coins,
  Crown,
  ImagePlus,
  Layers,
  type LucideIcon,
  Palette,
  Sparkles,
  Type,
  X,
  Zap,
} from 'lucide-react-native';
import { useState } from 'react';
import { Alert, Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useApi } from '../lib/api';
import { withAlpha } from '../lib/colors';
import { runCheckoutFlow } from '../lib/in-app-checkout';
import { useSession } from '../lib/session';
import { colors, radius, spacing } from '../lib/theme';
import { OrbitLoaderMini } from './OrbitLoader';
import { PurchaseConfirmingOverlay } from './PurchaseConfirmingOverlay';

type Feature = {
  icon: LucideIcon;
  title: string;
  copy: string;
};

const FEATURES: Feature[] = [
  {
    icon: BadgeCheck,
    title: 'Clans — private VIP groups with their own stocks',
    copy: 'Create or join a clan: invite-only or public, with your own roster, chat, scoped stocks, and leaderboards. Members get system-message updates when people join, leave, or get kicked.',
  },
  {
    icon: ImagePlus,
    title: 'Custom images on your stocks',
    copy: 'Upload your own PNG / JPG / WebP straight onto the stock tile. When an image is set, your picked color tints the display name; otherwise the tile renders as two shades of your color.',
  },
  {
    icon: Coins,
    title: '1% trading fees',
    copy: 'Down from 3%. Every buy and sell is cheaper for as long as you stay subscribed.',
  },
  {
    icon: Layers,
    title: '30 stock creations / month',
    copy: 'Free users get 10. Run more memes, kill more dead ones — three times the swing.',
  },
  {
    icon: Palette,
    title: 'Stock color picker',
    copy: 'Curated brand palette for every stock you launch. Drives the tile background, the accent text, and (when you upload an image) the display-name tint.',
  },
  {
    icon: Type,
    title: 'Custom display-name font',
    copy: "Pick from a curated set of display fonts for your stock's name — Space Grotesk, JetBrains Mono, and three brand-tuned alternatives.",
  },
  {
    icon: Sparkles,
    title: 'Verified checkmark',
    copy: "Lime tick next to your stock's name. On by default for VIP creators; toggle off if you want a subtler card.",
  },
  {
    icon: Zap,
    title: 'VIP profile cosmetics',
    copy: 'Username color + glow, profile-picture upload, prestige badge equip.',
  },
];

type Props = {
  visible: boolean;
  onClose: () => void;
};

/**
 * VIP upsell modal. Mirrors web's VipPromptProvider modal — full
 * feature list, intro pricing call-out, then Monthly / Yearly CTAs
 * that go straight into the in-app Stripe checkout.
 *
 * Used from /shop ("Check it out"), /settings (Unlock VIP), the
 * create-stock flow when a VIP-only field is interacted with, and
 * any future VIP-gated surface.
 */
export function VipPromptModal({ visible, onClose }: Props) {
  const insets = useSafeAreaInsets();
  const api = useApi();
  const session = useSession();
  const [busy, setBusy] = useState<'monthly' | 'yearly' | null>(null);
  const [confirming, setConfirming] = useState(false);

  async function start(plan: 'monthly' | 'yearly') {
    if (busy) return;
    setBusy(plan);
    try {
      const { url } = await api.startVipCheckout(plan);
      // Open the in-app browser AND start polling for the webhook
      // in parallel. As soon as /me reports `isVip === true`, the
      // poll auto-dismisses the Safari sheet — the user never has
      // to manually leave Stripe's success page.
      setConfirming(true);
      const result = await runCheckoutFlow(api, url, { mode: 'vip' });
      await session.reload();
      setConfirming(false);
      if (result === 'vip-active') {
        onClose();
        Alert.alert('VIP active!', 'Clans, custom stocks, 1% fees — all unlocked.');
      } else {
        Alert.alert(
          'Still processing',
          'Stripe is taking a beat. Your VIP activates as soon as the webhook lands.',
        );
      }
    } catch (err) {
      console.error('[stockwars] vip checkout failed', err);
      Alert.alert('Could not start checkout', 'Try again in a moment.');
    } finally {
      setBusy(null);
      setConfirming(false);
    }
  }

  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      onRequestClose={onClose}
      presentationStyle="overFullScreen"
    >
      <View style={styles.backdrop}>
        <View
          style={[
            styles.sheet,
            { paddingTop: insets.top + spacing.md, paddingBottom: insets.bottom + spacing.md },
          ]}
        >
          <View style={styles.header}>
            <View>
              <Text style={styles.eyebrow}>STOCK WARS</Text>
              <Text style={styles.title}>Everything VIP unlocks</Text>
            </View>
            <Pressable
              onPress={onClose}
              hitSlop={10}
              style={styles.closeBtn}
              accessibilityLabel="Close"
            >
              <X color={colors.textPrimary} size={22} strokeWidth={2.25} />
            </Pressable>
          </View>

          <ScrollView contentContainerStyle={styles.featuresScroll}>
            {FEATURES.map((feat) => (
              <View key={feat.title} style={styles.feature}>
                <View style={styles.featureIcon}>
                  <feat.icon color={colors.primary} size={20} strokeWidth={2.25} />
                </View>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={styles.featureTitle}>{feat.title}</Text>
                  <Text style={styles.featureCopy}>{feat.copy}</Text>
                </View>
              </View>
            ))}

            <View style={styles.introBlock}>
              <View style={styles.introPill}>
                <Text style={styles.introPillPct}>50%</Text>
                <Text style={styles.introPillLabel}>OFF</Text>
              </View>
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={styles.introTitle}>
                  <Sparkles color={colors.primary} size={14} strokeWidth={2.5} /> Limited-time intro
                </Text>
                <Text style={styles.introCopy}>
                  <Text style={styles.introCopyAccent}>
                    ${VIP_INTRO_PRICE_USD_MONTHLY.toFixed(2)}/mo
                  </Text>{' '}
                  for {VIP_INTRO_MONTHS} months, then ${VIP_PRICE_USD_MONTHLY.toFixed(2)}/mo. Cancel
                  anytime.
                </Text>
              </View>
            </View>
          </ScrollView>

          <View style={styles.ctaRow}>
            <Pressable
              onPress={() => void start('monthly')}
              disabled={busy !== null}
              style={({ pressed }) => [
                styles.cta,
                styles.ctaPrimary,
                pressed && !busy ? styles.ctaPressed : null,
                busy !== null && busy !== 'monthly' ? styles.ctaDisabled : null,
              ]}
            >
              {busy === 'monthly' ? (
                <OrbitLoaderMini />
              ) : (
                <Text style={styles.ctaPrimaryText}>
                  ${VIP_INTRO_PRICE_USD_MONTHLY.toFixed(2)}/mo
                </Text>
              )}
            </Pressable>
            <Pressable
              onPress={() => void start('yearly')}
              disabled={busy !== null}
              style={({ pressed }) => [
                styles.cta,
                styles.ctaSecondary,
                pressed && !busy ? styles.ctaPressed : null,
                busy !== null && busy !== 'yearly' ? styles.ctaDisabled : null,
              ]}
            >
              {busy === 'yearly' ? (
                <OrbitLoaderMini />
              ) : (
                <Text style={styles.ctaSecondaryText}>${VIP_PRICE_USD_ANNUAL.toFixed(2)}/yr</Text>
              )}
            </Pressable>
            <Pressable onPress={onClose} disabled={busy !== null} style={styles.maybeLater}>
              <Text style={styles.maybeLaterText}>MAYBE LATER</Text>
            </Pressable>
          </View>
          <Text style={styles.legal}>YEARLY: ~$6.25/MO EQUIVALENT · PLATINUM AT CHECKOUT</Text>
        </View>
      </View>
      <PurchaseConfirmingOverlay visible={confirming} mode="vip" />
    </Modal>
  );
}

/** Re-export so /shop can swap its "Check it out" button to spawn
 *  this modal alongside the existing CTAs. */
export function VipPromptOpenerButton({
  onOpen,
}: {
  onOpen: () => void;
}) {
  return (
    <Pressable
      onPress={onOpen}
      style={({ pressed }) => [styles.opener, pressed ? styles.openerPressed : null]}
    >
      <Crown color={colors.goldAccent} size={16} strokeWidth={2.25} />
      <Text style={styles.openerText}>See everything VIP unlocks</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.65)', justifyContent: 'flex-end' },
  sheet: {
    backgroundColor: colors.background,
    borderTopLeftRadius: radius.xl,
    borderTopRightRadius: radius.xl,
    paddingHorizontal: spacing.lg,
    maxHeight: '92%',
    gap: spacing.md,
  },

  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    gap: spacing.md,
  },
  eyebrow: {
    fontFamily: 'Menlo',
    fontSize: 11,
    letterSpacing: 0.6,
    color: colors.textSecondary,
    textTransform: 'uppercase',
    marginBottom: 4,
  },
  title: { color: colors.primary, fontSize: 28, fontWeight: '800', letterSpacing: -0.5 },
  closeBtn: {
    width: 32,
    height: 32,
    alignItems: 'center',
    justifyContent: 'center',
  },

  featuresScroll: { gap: spacing.md, paddingBottom: spacing.md },
  feature: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.md,
    paddingVertical: spacing.sm,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  featureIcon: {
    width: 36,
    height: 36,
    borderRadius: radius.full,
    backgroundColor: withAlpha(colors.primary, 0.12),
    borderWidth: 1,
    borderColor: withAlpha(colors.primary, 0.3),
    alignItems: 'center',
    justifyContent: 'center',
  },
  featureTitle: { color: colors.textPrimary, fontSize: 15, fontWeight: '800' },
  featureCopy: { color: colors.textSecondary, fontSize: 13, lineHeight: 18, marginTop: 4 },

  introBlock: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    borderRadius: radius.lg,
    borderWidth: 2,
    borderColor: colors.primary,
    backgroundColor: withAlpha(colors.primary, 0.1),
    padding: spacing.md,
    marginTop: spacing.sm,
  },
  introPill: {
    backgroundColor: colors.primary,
    borderRadius: radius.full,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs,
    alignItems: 'center',
  },
  introPillPct: { color: colors.background, fontWeight: '800', fontSize: 16, lineHeight: 18 },
  introPillLabel: {
    color: colors.background,
    fontFamily: 'Menlo',
    fontSize: 9,
    letterSpacing: 0.6,
    fontWeight: '700',
  },
  introTitle: { color: colors.textPrimary, fontSize: 14, fontWeight: '800' },
  introCopy: { color: colors.textSecondary, fontSize: 13, marginTop: 4, lineHeight: 18 },
  introCopyAccent: { color: colors.primary, fontWeight: '700' },

  ctaRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  cta: {
    flex: 1,
    minHeight: 48,
    borderRadius: radius.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  ctaPrimary: { backgroundColor: colors.primary },
  ctaSecondary: {
    backgroundColor: colors.surfaceElev,
    borderWidth: 1,
    borderColor: colors.border,
  },
  ctaPressed: { opacity: 0.9 },
  ctaDisabled: { opacity: 0.45 },
  ctaPrimaryText: { color: colors.background, fontWeight: '800', fontSize: 15 },
  ctaSecondaryText: { color: colors.textPrimary, fontWeight: '700', fontSize: 15 },
  maybeLater: { paddingHorizontal: spacing.md, paddingVertical: spacing.sm },
  maybeLaterText: {
    color: colors.textSecondary,
    fontFamily: 'Menlo',
    fontSize: 11,
    letterSpacing: 0.6,
    fontWeight: '700',
  },

  legal: {
    color: colors.textSecondary,
    fontFamily: 'Menlo',
    fontSize: 10,
    letterSpacing: 0.5,
    textAlign: 'center',
    marginTop: 4,
  },

  opener: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.xs,
    backgroundColor: withAlpha(colors.goldAccent, 0.1),
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: withAlpha(colors.goldAccent, 0.4),
    paddingVertical: spacing.md,
    paddingHorizontal: spacing.lg,
    minHeight: 44,
  },
  openerPressed: { opacity: 0.9 },
  openerText: { color: colors.goldAccent, fontWeight: '700', fontSize: 14 },
});
