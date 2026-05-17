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
  /** When the WebView navigates to a URL that matches one of these
   *  prefixes, the modal closes and reports `success`. Stripe's
   *  Checkout Session is created server-side with `success_url` and
   *  `cancel_url` — we treat the success page as "purchase complete"
   *  and the cancel page as "user bailed", without ever actually
   *  rendering them in the WebView. */
  successUrlPrefix: string;
  cancelUrlPrefix?: string;
  onClose: (outcome: Outcome) => void;
};

/**
 * Full-screen WebView modal that hosts Stripe Checkout INSIDE the
 * app. Previously, checkout used `WebBrowser.openBrowserAsync`
 * which presents Safari over the app — the user often ended up
 * sitting on Stripe's success page in a Safari sheet wondering
 * how to get back.
 *
 * This component intercepts WebView navigations. When Stripe
 * redirects to the configured `successUrlPrefix` (e.g.
 * `https://stockwars.app/checkout/success`), we close the modal
 * immediately and call `onClose('success')` so the parent can
 * trigger the post-checkout poller. The user never sees the
 * stockwars.app landing page — the modal disappears the moment
 * Stripe's hosted page redirects.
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

  // Reset the handled-flag whenever the modal opens fresh.
  if (!visible && handled.current) handled.current = false;

  function handleNavStart(nav: WebViewNavigation) {
    const target = nav.url;
    if (!target) return;
    if (handled.current) return;
    if (target.startsWith(successUrlPrefix)) {
      handled.current = true;
      onClose('success');
      return;
    }
    if (cancelUrlPrefix && target.startsWith(cancelUrlPrefix)) {
      handled.current = true;
      onClose('canceled');
      return;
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
              // Same interception, earlier in the lifecycle — closes
              // the modal BEFORE the success/cancel page is even
              // requested so the WebView doesn't briefly render
              // stockwars.app's landing.
              if (req.url.startsWith(successUrlPrefix)) {
                if (!handled.current) {
                  handled.current = true;
                  onClose('success');
                }
                return false;
              }
              if (cancelUrlPrefix && req.url.startsWith(cancelUrlPrefix)) {
                if (!handled.current) {
                  handled.current = true;
                  onClose('canceled');
                }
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
