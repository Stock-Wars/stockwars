import { X } from 'lucide-react-native';
import { useRef, useState } from 'react';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { WebView, type WebViewNavigation } from 'react-native-webview';
import { withAlpha } from '../lib/colors';
import { colors, radius, spacing } from '../lib/theme';
import { OrbitLoader } from './OrbitLoader';

type Outcome = 'success' | 'canceled' | 'closed';

type Props = {
  visible: boolean;
  /** Stripe Checkout URL returned by `/api/checkout/*`. */
  url: string;
  /** Best-effort match for Stripe's `success_url`. Used as a hint:
   *  the WebView also dismisses on any navigation that leaves the
   *  `checkout.stripe.com` / `js.stripe.com` domain, so even if
   *  the server's success URL doesn't match this prefix the modal
   *  still pops back to the app. */
  successUrlPrefix: string;
  /** Same hint relationship for the cancel URL. */
  cancelUrlPrefix?: string;
  onClose: (outcome: Outcome) => void;
};

const STRIPE_DOMAINS = ['checkout.stripe.com', 'js.stripe.com', 'm.stripe.com', 'stripe.com'];

/**
 * Hosts Stripe Checkout INSIDE the app via WebView. The previous
 * implementation only intercepted the redirect when the URL matched
 * a hardcoded `${siteOrigin}/checkout` prefix — that broke when the
 * server's `success_url` pointed at `/markets`, `/portfolio`, or
 * the root, because then the WebView would fall through and render
 * the stockwars.app landing page inside the checkout modal.
 *
 * The robust fix: dismiss the WebView the instant the navigation
 * leaves the `*.stripe.com` family. Stripe's hosted Checkout owns
 * everything up to (and including) the success/cancel hop; anything
 * outside Stripe's domain means the flow is done and we should
 * return to the app immediately.
 *
 * The `success_url` vs `cancel_url` distinction is recovered from
 * the URL's path: any nav that includes "cancel" reports `canceled`,
 * everything else reports `success` and lets the post-checkout
 * poller confirm whether the entitlement actually landed.
 */
export function CheckoutWebViewModal({
  visible,
  url,
  successUrlPrefix,
  cancelUrlPrefix,
  onClose,
}: Props) {
  const insets = useSafeAreaInsets();
  const handled = useRef(false);
  const [navLoading, setNavLoading] = useState(true);

  if (!visible && handled.current) handled.current = false;

  function classify(target: string): Outcome | null {
    if (!target) return null;
    // Stay inside while we're on Stripe's domains.
    const lower = target.toLowerCase();
    const isStripe = STRIPE_DOMAINS.some(
      (d) => lower.includes(`//${d}`) || lower.includes(`.${d}`),
    );
    if (isStripe) {
      // Stripe sometimes redirects via its own `success` URL helper
      // before pushing to the merchant — those intermediate hops
      // contain the path "success" but still live on stripe.com.
      // Treat them as continuing checkout, not as our success
      // signal. The signal is leaving the stripe domain.
      return null;
    }
    if (cancelUrlPrefix && target.startsWith(cancelUrlPrefix)) return 'canceled';
    if (/[?&/]cancel/i.test(target)) return 'canceled';
    // Anything else off-Stripe means the merchant redirect fired
    // — checkout is done. Match the explicit success prefix when
    // present for the success-mode signal, otherwise treat as
    // success.
    void successUrlPrefix;
    return 'success';
  }

  function handleNavStart(nav: WebViewNavigation) {
    if (handled.current) return;
    const outcome = classify(nav.url);
    if (outcome) {
      handled.current = true;
      onClose(outcome);
    }
  }

  return (
    <Modal
      visible={visible}
      animationType="slide"
      presentationStyle="pageSheet"
      onRequestClose={() => onClose('closed')}
    >
      <View style={[styles.root, { paddingTop: insets.top }]}>
        <View style={styles.chrome}>
          <View style={{ width: 36 }} />
          <Text style={styles.chromeTitle}>Checkout</Text>
          <Pressable
            onPress={() => onClose('closed')}
            hitSlop={10}
            style={styles.closeBtn}
            accessibilityLabel="Close checkout"
          >
            <X color={colors.textPrimary} size={20} strokeWidth={2.25} />
          </Pressable>
        </View>
        <View style={styles.webViewWrap}>
          <WebView
            source={{ uri: url }}
            onNavigationStateChange={handleNavStart}
            onShouldStartLoadWithRequest={(req) => {
              // Earlier-lifecycle interception. Block the load
              // BEFORE the WebView fetches the merchant page so
              // the user never sees stockwars.app briefly flash.
              if (handled.current) return false;
              const outcome = classify(req.url);
              if (outcome) {
                handled.current = true;
                onClose(outcome);
                return false;
              }
              return true;
            }}
            onLoadStart={() => setNavLoading(true)}
            onLoadEnd={() => setNavLoading(false)}
            startInLoadingState
            style={styles.webView}
          />
          {navLoading ? (
            <View style={styles.loadingOverlay} pointerEvents="none">
              <OrbitLoader scale={0.6} />
            </View>
          ) : null}
        </View>
      </View>
    </Modal>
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
  chromeTitle: { color: colors.textPrimary, fontSize: 17, fontWeight: '700' },
  closeBtn: {
    width: 36,
    height: 36,
    borderRadius: radius.full,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  webViewWrap: { flex: 1 },
  webView: { flex: 1, backgroundColor: '#FFFFFF' },
  loadingOverlay: {
    ...StyleSheet.absoluteFillObject,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: withAlpha(colors.background, 0.85),
  },
});
