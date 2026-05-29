import { type CurrencyPackTier, formatDollars } from '@stockwars/api-client';
import {
  CURRENCY_PACK_REWARDS,
  CURRENCY_PACK_TIERS,
  VIP_PRICE_USD_ANNUAL,
  VIP_PRICE_USD_MONTHLY,
} from '@stockwars/config';
import { Stack } from 'expo-router';
import { ChevronLeft, Crown, Sparkles } from 'lucide-react-native';
import { useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { StockWarsDots } from '../../src/components/StockWarsDots';
import { VipPromptModal, VipPromptOpenerButton } from '../../src/components/VipPromptModal';
import { useApi } from '../../src/lib/api';
import { withAlpha } from '../../src/lib/colors';
import { haptics } from '../../src/lib/haptics';
import { useSession } from '../../src/lib/session';
import { colors, radius, spacing } from '../../src/lib/theme';
import { useNativeCheckout } from '../../src/lib/use-native-checkout';
import { useSafeBack } from '../../src/lib/use-safe-back';

/**
 * Shop screen. Lists the seven currency-pack tiers + the two VIP
 * plans. Tapping a pack POSTs `/api/checkout/currency-pack` which
 * returns a Stripe Checkout URL — we open that URL in an in-app
 * browser session (expo-web-browser) so the user never leaves the
 * app shell. On dismiss we reload /me so the freshly-credited
 * cash balance reflects immediately.
 *
 * Same flow as web's currency-packs/VipPrompt — backend contract is
 * identical, just adapted to mobile's "open URL in browser, wait for
 * dismissal, reload" lifecycle instead of a hosted redirect.
 */
export default function ShopScreen() {
  const insets = useSafeAreaInsets();
  const onBack = useSafeBack();
  const api = useApi();
  const session = useSession();
  const [busyTier, setBusyTier] = useState<CurrencyPackTier | 'VIP_MONTHLY' | 'VIP_YEARLY' | null>(
    null,
  );
  const [vipPromptOpen, setVipPromptOpen] = useState(false);
  // Native Stripe PaymentSheet — Apple Pay / Google Pay / card entry,
  // hosted by the OS, no WebView. Returns a discriminated outcome
  // we can translate into a single Alert.
  const checkout = useNativeCheckout(api);

  async function purchasePack(tier: CurrencyPackTier) {
    if (busyTier) return;
    setBusyTier(tier);
    const baselineCents =
      session.state.kind === 'ready' ? BigInt(session.state.user.cashBalance) : 0n;
    const result = await checkout.start({
      kind: 'pack',
      tier,
      baselineBalanceCents: baselineCents,
    });
    // Optimistic: the moment Stripe says "paid" we apply the
    // currency-pack reward locally so the user sees their new
    // balance instantly. The webhook still commits the canonical
    // row in the background; the next `reload()` overwrites this
    // optimistic patch with the authoritative server state.
    if (result.kind === 'completed' && session.state.kind === 'ready') {
      const reward = CURRENCY_PACK_REWARDS[tier];
      const optimisticCash = baselineCents + BigInt(reward.cashCents);
      session.patchOptimistic({ cashBalance: optimisticCash.toString() });
    }
    void session.reload();
    setBusyTier(null);
    handleOutcome(result, 'pack');
  }

  async function purchaseVip(plan: 'monthly' | 'yearly') {
    const key = plan === 'monthly' ? 'VIP_MONTHLY' : 'VIP_YEARLY';
    if (busyTier) return;
    setBusyTier(key);
    const result = await checkout.start({ kind: 'vip', plan });
    if (result.kind === 'completed') {
      session.patchOptimistic({ isVip: true });
    }
    void session.reload();
    setBusyTier(null);
    handleOutcome(result, 'vip');
  }

  function handleOutcome(
    result: Awaited<ReturnType<typeof checkout.start>>,
    product: 'pack' | 'vip',
  ) {
    if (result.kind === 'completed') {
      haptics.success();
      Alert.alert(
        product === 'vip' ? 'VIP active!' : 'Cash added!',
        product === 'vip'
          ? 'Clans, custom stocks, 1% fees — all unlocked.'
          : 'Your balance is updated. Trade away.',
      );
    } else if (result.kind === 'already-vip') {
      Alert.alert(
        "You're already VIP",
        'Your subscription is still active. Manage it from Settings → Billing.',
      );
    } else if (result.kind === 'failed') {
      haptics.error();
      Alert.alert('Payment failed', result.message);
    }
    // 'canceled' → no toast; the user closed the sheet intentionally.
  }

  return (
    <View style={[styles.root, { paddingTop: insets.top }]}>
      <Stack.Screen options={{ headerShown: false }} />
      <View style={styles.chrome}>
        <Pressable onPress={onBack} hitSlop={10} style={styles.chromeBtn}>
          <ChevronLeft color={colors.textPrimary} size={26} strokeWidth={2.25} />
        </Pressable>
        <Text style={styles.chromeTitle}>Shop</Text>
        <View style={styles.chromeBtn} />
      </View>

      <ScrollView contentContainerStyle={styles.scroll}>
        <View style={styles.hero}>
          <Text style={styles.h1}>Stack the bag.</Text>
          <Text style={styles.heroCopy}>
            Top up your play-money cash, or unlock VIP for 1% trading fees, custom stock tiles, and
            clan chat.
          </Text>
        </View>

        <Text style={styles.sectionLabel}>Currency packs</Text>
        <View style={{ gap: spacing.sm }}>
          {CURRENCY_PACK_TIERS.map((tier) => (
            <PackCard
              key={tier}
              tier={tier}
              busy={busyTier === tier}
              disabled={busyTier !== null && busyTier !== tier}
              onPress={() => void purchasePack(tier)}
            />
          ))}
        </View>

        <Text style={styles.sectionLabel}>VIP membership</Text>
        <View style={styles.vipCard}>
          <View style={styles.vipHeader}>
            <View style={styles.vipIcon}>
              <Crown color={colors.goldAccent} size={22} strokeWidth={2.25} />
            </View>
            <Text style={styles.vipTitle}>Stock Wars VIP</Text>
          </View>
          <Text style={styles.vipCopy}>
            1% trading fees · custom stock tiles · clan chat · VIP profile cosmetics.
          </Text>
          <View style={styles.vipBtnRow}>
            <Pressable
              onPress={() => void purchaseVip('monthly')}
              disabled={busyTier !== null}
              style={({ pressed }) => [
                styles.vipBtn,
                styles.vipBtnPrimary,
                pressed ? styles.vipBtnPressed : null,
                busyTier !== null && busyTier !== 'VIP_MONTHLY' ? styles.vipBtnDisabled : null,
              ]}
            >
              {busyTier === 'VIP_MONTHLY' ? (
                <StockWarsDots size="md" />
              ) : (
                <>
                  <Text style={styles.vipBtnTitle}>Monthly</Text>
                  <Text style={styles.vipBtnPrice}>${VIP_PRICE_USD_MONTHLY.toFixed(2)}/mo</Text>
                </>
              )}
            </Pressable>
            <Pressable
              onPress={() => void purchaseVip('yearly')}
              disabled={busyTier !== null}
              style={({ pressed }) => [
                styles.vipBtn,
                styles.vipBtnSecondary,
                pressed ? styles.vipBtnPressed : null,
                busyTier !== null && busyTier !== 'VIP_YEARLY' ? styles.vipBtnDisabled : null,
              ]}
            >
              {busyTier === 'VIP_YEARLY' ? (
                <StockWarsDots size="md" />
              ) : (
                <>
                  <Text style={[styles.vipBtnTitle, { color: colors.textPrimary }]}>Annual</Text>
                  <Text style={[styles.vipBtnPrice, { color: colors.textPrimary }]}>
                    ${VIP_PRICE_USD_ANNUAL.toFixed(2)}/yr
                  </Text>
                </>
              )}
            </Pressable>
          </View>
          <View style={{ marginTop: spacing.sm }}>
            <VipPromptOpenerButton onOpen={() => setVipPromptOpen(true)} />
          </View>
        </View>

        <Text style={styles.legal}>
          Stock Wars uses play money. Currency packs add in-game cash; no cash-out, no real
          securities. 13+ only.
        </Text>
      </ScrollView>
      <VipPromptModal visible={vipPromptOpen} onClose={() => setVipPromptOpen(false)} />
      {checkout.ui}
    </View>
  );
}

function PackCard({
  tier,
  busy,
  disabled,
  onPress,
}: {
  tier: CurrencyPackTier;
  busy: boolean;
  disabled: boolean;
  onPress: () => void;
}) {
  const reward = CURRENCY_PACK_REWARDS[tier];
  const cashLabel = formatDollars(reward.cashCents, { compact: true });
  const usd = (reward.priceCents / 100).toFixed(2);
  const anchorUsd = (reward.originalPriceCents / 100).toFixed(2);
  const hasAnchor = reward.originalPriceCents > reward.priceCents;
  const savingsPct = hasAnchor
    ? Math.round(
        ((reward.originalPriceCents - reward.priceCents) / reward.originalPriceCents) * 100,
      )
    : 0;
  const highlighted = Boolean(reward.highlight);
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled || busy}
      style={({ pressed }) => [
        styles.packCard,
        highlighted ? styles.packCardHighlight : null,
        pressed && !disabled && !busy ? styles.packCardPressed : null,
        disabled ? styles.packCardDisabled : null,
      ]}
    >
      <View style={styles.packLeft}>
        <View style={[styles.packIcon, highlighted ? styles.packIconHighlight : null]}>
          <Sparkles
            color={highlighted ? colors.primary : colors.goldAccent}
            size={20}
            strokeWidth={2.25}
          />
        </View>
        <View>
          <Text style={styles.packCash}>{cashLabel}</Text>
          <View style={styles.packLabelRow}>
            <Text style={styles.packLabel}>{reward.label}</Text>
            {reward.bonusPct > 0 ? (
              <Text style={styles.packBonus}>+{reward.bonusPct}% bonus</Text>
            ) : null}
          </View>
        </View>
      </View>
      <View style={styles.packRight}>
        {busy ? (
          <StockWarsDots size="md" />
        ) : (
          <>
            {hasAnchor ? <Text style={styles.packAnchor}>${anchorUsd}</Text> : null}
            <Text style={styles.packPrice}>${usd}</Text>
            {hasAnchor ? <Text style={styles.packSavings}>save {savingsPct}%</Text> : null}
          </>
        )}
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.background },
  chrome: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  chromeBtn: { width: 36, height: 36, alignItems: 'center', justifyContent: 'center' },
  chromeTitle: { color: colors.textPrimary, fontSize: 17, fontWeight: '700' },

  scroll: { padding: spacing.lg, gap: spacing.lg, paddingBottom: spacing['3xl'] },

  hero: { gap: spacing.sm },
  h1: { color: colors.textPrimary, fontSize: 34, fontWeight: '800', letterSpacing: -0.5 },
  heroCopy: { color: colors.textSecondary, fontSize: 15, lineHeight: 22 },

  sectionLabel: {
    fontFamily: 'Menlo',
    fontSize: 10,
    letterSpacing: 0.6,
    textTransform: 'uppercase',
    color: colors.textSecondary,
    marginLeft: spacing.xs,
  },

  packCard: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: spacing.md,
    padding: spacing.lg,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  packCardHighlight: {
    borderColor: colors.primary,
    backgroundColor: withAlpha(colors.primary, 0.06),
  },
  packCardPressed: { transform: [{ scale: 0.99 }] },
  packCardDisabled: { opacity: 0.45 },

  packLeft: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, flex: 1, minWidth: 0 },
  packIcon: {
    width: 40,
    height: 40,
    borderRadius: radius.full,
    backgroundColor: withAlpha(colors.goldAccent, 0.15),
    alignItems: 'center',
    justifyContent: 'center',
  },
  packIconHighlight: { backgroundColor: withAlpha(colors.primary, 0.15) },
  packCash: { fontFamily: 'Menlo', color: colors.primary, fontSize: 18, fontWeight: '800' },
  packLabelRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, marginTop: 2 },
  packLabel: { color: colors.textPrimary, fontSize: 13, fontWeight: '600' },
  packBonus: {
    fontFamily: 'Menlo',
    fontSize: 10,
    color: colors.success,
    letterSpacing: 0.4,
    textTransform: 'uppercase',
    fontWeight: '700',
  },

  packRight: { alignItems: 'flex-end', gap: 2, minWidth: 70 },
  packAnchor: {
    fontFamily: 'Menlo',
    fontSize: 11,
    color: colors.textSecondary,
    textDecorationLine: 'line-through',
  },
  packPrice: { color: colors.textPrimary, fontSize: 17, fontWeight: '800' },
  packSavings: {
    fontFamily: 'Menlo',
    fontSize: 9,
    color: colors.primary,
    letterSpacing: 0.4,
    textTransform: 'uppercase',
    fontWeight: '700',
  },

  vipCard: {
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: withAlpha(colors.goldAccent, 0.5),
    backgroundColor: withAlpha(colors.goldAccent, 0.04),
    padding: spacing.lg,
    gap: spacing.md,
  },
  vipHeader: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  vipIcon: {
    width: 40,
    height: 40,
    borderRadius: radius.full,
    backgroundColor: withAlpha(colors.goldAccent, 0.15),
    alignItems: 'center',
    justifyContent: 'center',
  },
  vipTitle: { color: colors.textPrimary, fontSize: 18, fontWeight: '800' },
  vipCopy: { color: colors.textSecondary, fontSize: 14, lineHeight: 20 },
  vipBtnRow: { flexDirection: 'row', gap: spacing.sm },
  vipBtn: {
    flex: 1,
    minHeight: 56,
    borderRadius: radius.md,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: spacing.md,
  },
  vipBtnPrimary: { backgroundColor: colors.goldAccent },
  vipBtnSecondary: {
    backgroundColor: colors.surfaceElev,
    borderWidth: 1,
    borderColor: colors.border,
  },
  vipBtnPressed: { opacity: 0.9 },
  vipBtnDisabled: { opacity: 0.45 },
  vipBtnTitle: { color: colors.background, fontWeight: '800', fontSize: 14 },
  vipBtnPrice: { color: colors.background, fontFamily: 'Menlo', fontSize: 12, marginTop: 2 },

  legal: {
    textAlign: 'center',
    color: colors.textSecondary,
    fontSize: 12,
    lineHeight: 18,
    marginTop: spacing.md,
  },
});
