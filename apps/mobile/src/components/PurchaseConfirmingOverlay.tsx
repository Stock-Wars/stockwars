import { Modal, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { withAlpha } from '../lib/colors';
import { colors, radius, spacing } from '../lib/theme';
import { OrbitLoader } from './OrbitLoader';

type Props = {
  visible: boolean;
  /** What the user just bought. Shapes the headline copy. */
  mode: 'vip' | 'pack' | null;
};

/**
 * Full-screen "we're finalizing your purchase" overlay shown after
 * the user dismisses the Stripe Checkout in-app browser. Polls the
 * server in the background (see `confirmPurchaseAfterCheckout`) and
 * stays up until the webhook has visibly landed.
 *
 * Why an overlay rather than a toast: the Stripe webhook typically
 * fires within a second or two, but cold-start cases can take 10s+.
 * Showing the orbit loader with a "Confirming your purchase…"
 * caption makes the wait feel intentional rather than broken.
 */
export function PurchaseConfirmingOverlay({ visible, mode }: Props) {
  const insets = useSafeAreaInsets();
  const headline =
    mode === 'vip' ? 'Activating VIP…' : mode === 'pack' ? 'Crediting your cash…' : 'Confirming…';
  const sub =
    mode === 'vip'
      ? 'Stripe just confirmed — finalizing your subscription.'
      : mode === 'pack'
        ? 'Stripe just confirmed — adding the cash to your balance.'
        : 'Hang tight…';
  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      presentationStyle="overFullScreen"
      onRequestClose={() => {}}
    >
      <View style={[styles.root, { paddingTop: insets.top, paddingBottom: insets.bottom }]}>
        <View style={styles.scrim} />
        <View style={styles.card}>
          <OrbitLoader scale={0.7} />
          <Text style={styles.headline}>{headline}</Text>
          <Text style={styles.sub}>{sub}</Text>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  scrim: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: withAlpha(colors.background, 0.95),
  },
  card: {
    alignItems: 'center',
    gap: spacing.md,
    paddingVertical: spacing['2xl'],
    paddingHorizontal: spacing['2xl'],
    borderRadius: radius.xl,
  },
  headline: { color: colors.textPrimary, fontSize: 22, fontWeight: '800', marginTop: spacing.md },
  sub: {
    color: colors.textSecondary,
    fontSize: 14,
    textAlign: 'center',
    maxWidth: 280,
    lineHeight: 20,
  },
});
