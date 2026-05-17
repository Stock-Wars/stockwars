import {
  ApiError,
  type MeResponse,
  type ReferralsResponse,
  formatDollars,
} from '@stockwars/api-client';
import * as Clipboard from 'expo-clipboard';
import { Stack, useRouter } from 'expo-router';
import { CheckCircle2, ChevronLeft, Clock, Copy, Share2 } from 'lucide-react-native';
import { useCallback, useEffect, useState } from 'react';
import { Pressable, ScrollView, Share, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { OrbitLoaderScreen } from '../../src/components/OrbitLoader';
import { useApi } from '../../src/lib/api';
import { withAlpha } from '../../src/lib/colors';
import { apiBaseUrl } from '../../src/lib/env';
import { colors, radius, spacing } from '../../src/lib/theme';
import { useDeferredLoading } from '../../src/lib/use-deferred-loading';
import { useSafeBack } from '../../src/lib/use-safe-back';

type LoadState =
  | { kind: 'loading' }
  | { kind: 'ready'; me: MeResponse['user']; referrals: ReferralsResponse }
  | { kind: 'error'; message: string };

/**
 * Refer-a-friend hub. Mobile port of apps/web's /refer page. Pulls
 * /api/me + /api/me/referrals in parallel and surfaces the user's
 * referral link, paid + pending counts, total earnings, and a feed
 * of friends pulled in so far.
 *
 * The "share link" affordance uses RN's built-in Share sheet rather
 * than the web's custom ShareButton dropdown — same end behavior,
 * same OG-card pull-through on iOS Messages / Mail / Twitter.
 */
export default function ReferScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const onBack = useSafeBack();
  const api = useApi();
  const [state, setState] = useState<LoadState>({ kind: 'loading' });
  const [copied, setCopied] = useState(false);

  const reload = useCallback(async () => {
    try {
      const [meRes, referrals] = await Promise.all([api.me(), api.myReferrals()]);
      setState({ kind: 'ready', me: meRes.user, referrals });
    } catch (err) {
      const msg =
        err instanceof ApiError && err.status === 401
          ? 'Sign in to manage your referrals.'
          : 'Could not load referrals.';
      setState({ kind: 'error', message: msg });
    }
  }, [api]);

  useEffect(() => {
    void reload();
  }, [reload]);

  const showLoader = useDeferredLoading(state.kind === 'loading');
  if (state.kind === 'loading') {
    return showLoader ? <OrbitLoaderScreen /> : null;
  }

  if (state.kind === 'error') {
    return (
      <View style={[styles.root, { paddingTop: insets.top }]}>
        <Stack.Screen options={{ headerShown: false }} />
        <TopChrome onBack={onBack} />
        <View style={styles.center}>
          <Text style={styles.errorText}>{state.message}</Text>
        </View>
      </View>
    );
  }

  const { me, referrals } = state;
  // The /r/<code> short link is hosted on the web app, not the API,
  // so we use the site origin (best-effort derived from the API URL
  // by replacing the api subdomain — falls back to the link working
  // anywhere the user pastes it).
  const siteOrigin =
    apiBaseUrl.replace(/(:\d+)?$/, '').replace(/\/api\/?$/, '') || 'https://stockwars.app';
  const referralUrl = `${siteOrigin === apiBaseUrl ? 'https://stockwars.app' : siteOrigin}/r/${me.referralCode}`;

  async function copyLink() {
    try {
      await Clipboard.setStringAsync(referralUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch (err) {
      console.warn('[stockwars] clipboard copy failed', err);
    }
  }

  async function shareLink() {
    try {
      await Share.share({
        message: `Trade stocks of anything on Stock Wars — sign up with my link and we both get +$5,000: ${referralUrl}`,
        url: referralUrl,
      });
    } catch (err) {
      console.warn('[stockwars] share failed', err);
    }
  }

  return (
    <View style={[styles.root, { paddingTop: insets.top }]}>
      <Stack.Screen options={{ headerShown: false }} />
      <TopChrome onBack={onBack} />
      <ScrollView contentContainerStyle={styles.scroll}>
        <View style={styles.heroBlock}>
          <Text style={styles.h1}>Get +$5,000{'\n'}per friend</Text>
          <Text style={styles.heroCopy}>
            You and your friend both get +$5,000 when they make their first trade. No cap on how
            many you can pull in.
          </Text>
        </View>

        <View style={styles.earnedCard}>
          <Text style={styles.dim}>Earned so far</Text>
          <Text
            style={styles.earnedValue}
            numberOfLines={1}
            adjustsFontSizeToFit
            accessibilityLabel={`Earned ${formatDollars(referrals.totalEarnedCents)}`}
          >
            {formatDollars(referrals.totalEarnedCents)}
          </Text>
          <View style={styles.statsGrid}>
            <Stat label="Paid" value={referrals.paidCount} accent="lime" />
            <Stat label="Pending" value={referrals.pendingCount} />
          </View>
        </View>

        <View style={styles.linkCard}>
          <Text style={styles.dim}>Your link</Text>
          <View style={styles.linkBox}>
            <Text style={styles.linkText} numberOfLines={2}>
              {referralUrl}
            </Text>
          </View>
          <View style={styles.actions}>
            <Pressable
              onPress={copyLink}
              style={({ pressed }) => [styles.copyBtn, pressed ? styles.copyBtnPressed : null]}
            >
              <Copy color={colors.textPrimary} size={16} strokeWidth={2.25} />
              <Text style={styles.copyBtnText}>{copied ? 'Copied!' : 'Copy link'}</Text>
            </Pressable>
            <Pressable
              onPress={shareLink}
              style={({ pressed }) => [styles.shareBtn, pressed ? styles.shareBtnPressed : null]}
            >
              <Share2 color={colors.background} size={16} strokeWidth={2.5} />
              <Text style={styles.shareBtnText}>Share</Text>
            </Pressable>
          </View>
        </View>

        <Text style={styles.sectionTitle}>Friends you've pulled in</Text>
        {referrals.entries.length === 0 ? (
          <View style={styles.empty}>
            <Text style={styles.emptyText}>
              Nobody yet — share your link and they'll show up here.
            </Text>
          </View>
        ) : (
          <View style={{ gap: spacing.xs }}>
            {referrals.entries.map((entry, idx) => (
              <View key={`${entry.username}-${idx}`} style={styles.row}>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text
                    style={[styles.rowName, entry.displayIsDeleted ? styles.rowNameDeleted : null]}
                    numberOfLines={1}
                  >
                    {entry.displayIsDeleted ? 'deleted account' : `@${entry.username}`}
                  </Text>
                  <Text style={styles.rowSub}>
                    Joined{' '}
                    {new Date(entry.joinedAt).toLocaleDateString('en-US', {
                      month: 'short',
                      day: 'numeric',
                      year: 'numeric',
                    })}
                  </Text>
                </View>
                {entry.bonusPaid ? (
                  <View style={[styles.pill, styles.pillPaid]}>
                    <CheckCircle2 color={colors.primary} size={12} strokeWidth={2.25} />
                    <Text style={[styles.pillText, { color: colors.primary }]}>Paid</Text>
                  </View>
                ) : (
                  <View style={[styles.pill, styles.pillPending]}>
                    <Clock color={colors.textSecondary} size={12} strokeWidth={2.25} />
                    <Text style={[styles.pillText, { color: colors.textSecondary }]}>
                      {entry.completedFirstTrade ? 'Processing' : 'Awaiting trade'}
                    </Text>
                  </View>
                )}
              </View>
            ))}
          </View>
        )}
      </ScrollView>
    </View>
  );
}

function Stat({ label, value, accent }: { label: string; value: number; accent?: 'lime' }) {
  return (
    <View style={styles.statCell}>
      <Text style={styles.statLabel}>{label}</Text>
      <Text style={[styles.statValue, accent === 'lime' ? { color: colors.primary } : null]}>
        {value}
      </Text>
    </View>
  );
}

function TopChrome({ onBack }: { onBack: () => void }) {
  return (
    <View style={styles.chrome}>
      <Pressable onPress={onBack} hitSlop={10} style={styles.chromeBtn} accessibilityLabel="Back">
        <ChevronLeft color={colors.textPrimary} size={26} strokeWidth={2.25} />
      </Pressable>
      <Text style={styles.chromeTitle}>Refer a friend</Text>
      <View style={styles.chromeBtn} />
    </View>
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
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: spacing.lg },
  errorText: { color: colors.textSecondary },

  heroBlock: { gap: spacing.sm },
  h1: {
    color: colors.textPrimary,
    fontSize: 34,
    fontWeight: '800',
    letterSpacing: -0.5,
    lineHeight: 38,
  },
  heroCopy: { color: colors.textSecondary, fontSize: 15, lineHeight: 22 },

  earnedCard: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.xl,
    gap: spacing.md,
  },
  dim: {
    fontFamily: 'Menlo',
    fontSize: 10,
    letterSpacing: 0.6,
    textTransform: 'uppercase',
    color: colors.textSecondary,
  },
  earnedValue: {
    fontFamily: 'Menlo',
    fontSize: 40,
    color: colors.primary,
    fontWeight: '800',
  },

  statsGrid: { flexDirection: 'row', gap: spacing.sm },
  statCell: {
    flex: 1,
    backgroundColor: colors.surfaceElev,
    borderRadius: radius.md,
    paddingVertical: spacing.md,
    paddingHorizontal: spacing.md,
    alignItems: 'center',
    gap: 4,
  },
  statLabel: {
    fontFamily: 'Menlo',
    fontSize: 10,
    letterSpacing: 0.6,
    textTransform: 'uppercase',
    color: colors.textSecondary,
  },
  statValue: { color: colors.textPrimary, fontSize: 20, fontWeight: '800' },

  linkCard: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.lg,
    gap: spacing.md,
  },
  linkBox: {
    backgroundColor: colors.surfaceElev,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.md,
  },
  linkText: {
    fontFamily: 'Menlo',
    color: colors.textPrimary,
    fontSize: 13,
  },
  actions: { flexDirection: 'row', gap: spacing.sm },
  copyBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.xs,
    backgroundColor: colors.surfaceElev,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    paddingVertical: spacing.md,
    minHeight: 48,
  },
  copyBtnPressed: { borderColor: withAlpha(colors.primary, 0.5) },
  copyBtnText: { color: colors.textPrimary, fontWeight: '700', fontSize: 14 },
  shareBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.xs,
    backgroundColor: colors.primary,
    borderRadius: radius.md,
    paddingVertical: spacing.md,
    minHeight: 48,
  },
  shareBtnPressed: { opacity: 0.9 },
  shareBtnText: { color: colors.background, fontWeight: '800', fontSize: 14 },

  sectionTitle: { color: colors.textPrimary, fontSize: 18, fontWeight: '700' },
  empty: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.xl,
  },
  emptyText: { color: colors.textSecondary, fontSize: 14, textAlign: 'center' },

  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.md,
  },
  rowName: { color: colors.textPrimary, fontSize: 14, fontWeight: '700' },
  rowNameDeleted: { color: colors.textSecondary, fontStyle: 'italic' },
  rowSub: { fontFamily: 'Menlo', color: colors.textSecondary, fontSize: 11, marginTop: 2 },
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: spacing.md,
    paddingVertical: 4,
    borderRadius: radius.full,
  },
  pillPaid: { backgroundColor: withAlpha(colors.primary, 0.12) },
  pillPending: { backgroundColor: colors.surfaceElev },
  pillText: {
    fontFamily: 'Menlo',
    fontSize: 10,
    letterSpacing: 0.6,
    textTransform: 'uppercase',
    fontWeight: '700',
  },
});
