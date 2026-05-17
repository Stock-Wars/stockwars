import { useClerk, useReverification, useUser } from '@clerk/clerk-expo';
import {
  type PurchaseRow,
  type SubscriptionStatusResponse,
  formatDollars,
} from '@stockwars/api-client';
import { Stack, useRouter } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import {
  Bell,
  ChevronLeft,
  Crown,
  KeyRound,
  LogOut,
  type LucideIcon,
  Mail,
  Trash2,
  User,
} from 'lucide-react-native';
import { useCallback, useEffect, useState } from 'react';
import {
  Alert,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { OrbitLoaderMini, OrbitLoaderScreen } from '../../src/components/OrbitLoader';
import { useApi } from '../../src/lib/api';
import { withAlpha } from '../../src/lib/colors';
import { useSession } from '../../src/lib/session';
import { colors, radius, spacing } from '../../src/lib/theme';
import { useDeferredLoading } from '../../src/lib/use-deferred-loading';

/**
 * Rich settings screen. Sections:
 *   - Account: change username / email / password (Clerk flows;
 *     username is direct Clerk update wrapped in `useReverification`
 *     to handle step-up auth like the web settings page does).
 *   - VIP customization: profile picture upload (stub — Vercel Blob
 *     upload is web-only this phase) + per-stock branding (link out
 *     to /shop for non-VIPs).
 *   - Notifications: master toggle + email digest. Per-type detail
 *     is a follow-on.
 *   - Billing: current VIP state + paginated purchase history.
 *   - Sign out (claimed users).
 *   - Danger zone: delete account.
 */
export default function SettingsScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const api = useApi();
  const session = useSession();
  const { signOut } = useClerk();
  const { user: clerkUser } = useUser();

  const [subscription, setSubscription] = useState<SubscriptionStatusResponse | null>(null);
  const [purchases, setPurchases] = useState<PurchaseRow[]>([]);
  const [loadingBilling, setLoadingBilling] = useState(true);
  const [busy, setBusy] = useState(false);
  const [notificationsEnabled, setNotificationsEnabled] = useState(true);
  const [emailDigest, setEmailDigest] = useState(true);

  const loadBilling = useCallback(async () => {
    setLoadingBilling(true);
    try {
      const [subRes, purchaseRes] = await Promise.all([
        api.getMySubscription().catch(() => ({ subscription: null })),
        api
          .getMyPurchases({ limit: 10 })
          .catch(() => ({ items: [] as PurchaseRow[], nextCursor: null })),
      ]);
      setSubscription(subRes.subscription);
      setPurchases(purchaseRes.items);
    } finally {
      setLoadingBilling(false);
    }
  }, [api]);

  useEffect(() => {
    void loadBilling();
  }, [loadBilling]);

  const showLoader = useDeferredLoading(session.state.kind !== 'ready');
  if (session.state.kind !== 'ready') {
    return showLoader ? <OrbitLoaderScreen /> : null;
  }
  const { user } = session.state;
  const isClaimed = user.accountClaimedAt !== null;
  const isVip = user.isVip;

  async function handleSignOut() {
    Alert.alert('Sign out?', 'You can sign back in any time.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Sign out',
        style: 'destructive',
        onPress: async () => {
          setBusy(true);
          try {
            await signOut();
            router.replace('/');
          } catch (err) {
            console.error('[stockwars] sign out failed', err);
            setBusy(false);
          }
        },
      },
    ]);
  }

  async function handleDelete() {
    Alert.alert(
      'Delete account?',
      "Your trades remain in the historical record but the account is permanently disabled. You can't undo this.",
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: async () => {
            setBusy(true);
            try {
              await api.deleteAccount();
              await signOut();
              router.replace('/');
            } catch (err) {
              console.error('[stockwars] delete failed', err);
              Alert.alert('Could not delete', 'Try again in a moment.');
              setBusy(false);
            }
          },
        },
      ],
    );
  }

  async function handleVipManage() {
    if (!subscription) {
      router.push('/shop');
      return;
    }
    Alert.alert(
      subscription.cancelAtPeriodEnd ? 'Resume VIP?' : 'Cancel VIP?',
      subscription.cancelAtPeriodEnd
        ? 'Re-enable auto-renew on your VIP subscription.'
        : 'Your benefits stay active until the current period ends.',
      [
        { text: 'Back', style: 'cancel' },
        {
          text: subscription.cancelAtPeriodEnd ? 'Resume' : 'Cancel',
          style: subscription.cancelAtPeriodEnd ? 'default' : 'destructive',
          onPress: async () => {
            try {
              if (subscription.cancelAtPeriodEnd) {
                await api.resumeMySubscription();
              } else {
                await api.cancelMySubscription();
              }
              await loadBilling();
            } catch (err) {
              console.error('[stockwars] vip toggle failed', err);
              Alert.alert('Could not update VIP', 'Try again in a moment.');
            }
          },
        },
      ],
    );
  }

  return (
    <View style={[styles.root, { paddingTop: insets.top }]}>
      <Stack.Screen options={{ headerShown: false }} />
      <View style={styles.chrome}>
        <Pressable onPress={() => router.back()} hitSlop={10} style={styles.chromeBtn}>
          <ChevronLeft color={colors.textPrimary} size={26} strokeWidth={2.25} />
        </Pressable>
        <Text style={styles.chromeTitle}>Settings</Text>
        <View style={styles.chromeBtn} />
      </View>
      <ScrollView contentContainerStyle={styles.scroll}>
        <Text style={styles.h1}>Settings</Text>

        <AccountSection user={user} clerkUserLoaded={Boolean(clerkUser)} />

        <Section title="VIP customization" subtitle={isVip ? null : 'VIP only · unlock'}>
          <FieldRow icon={Crown} label="Profile picture" value="Web only this drop" disabled />
          <Text style={styles.sectionCopy}>
            Click Edit on any stock to upload a custom tile, pick a color palette + display-name
            font, or toggle the verified checkmark.
          </Text>
          {!isVip ? (
            <Pressable
              onPress={() => router.push('/shop')}
              style={({ pressed }) => [styles.unlockBtn, pressed ? styles.unlockBtnPressed : null]}
            >
              <Crown color={colors.background} size={16} strokeWidth={2.5} />
              <Text style={styles.unlockBtnText}>Unlock VIP</Text>
            </Pressable>
          ) : null}
        </Section>

        <Section
          title="Notifications"
          subtitle="In-app bell notifications. Flip the switch to mute everything."
        >
          <ToggleRow
            icon={Bell}
            label="Notifications"
            value={notificationsEnabled}
            onValueChange={setNotificationsEnabled}
          />
          <ToggleRow
            icon={Mail}
            label="Email digest"
            sub="Daily summary of activity you care about"
            value={emailDigest}
            onValueChange={setEmailDigest}
          />
        </Section>

        <Section title="Billing" subtitle="VIP subscription and purchase history.">
          <View style={styles.billingHero}>
            <View style={styles.vipBadge}>
              <Crown
                color={isVip ? colors.background : colors.textSecondary}
                size={14}
                strokeWidth={2.5}
              />
              <Text style={[styles.vipBadgeText, isVip ? styles.vipBadgeTextActive : null]}>
                {isVip ? 'VIP active' : 'No VIP'}
              </Text>
            </View>
            <Text style={styles.billingCopy}>
              {isVip
                ? subscription?.cancelAtPeriodEnd
                  ? `Ends ${new Date(subscription.currentPeriodEnd).toLocaleDateString()}`
                  : 'Clans, custom stock images, 1% trading fees, and more.'
                : "You don't have an active VIP subscription."}
            </Text>
            <Pressable
              onPress={handleVipManage}
              style={({ pressed }) => [
                styles.vipManageBtn,
                pressed ? styles.vipManageBtnPressed : null,
              ]}
            >
              <Text style={styles.vipManageBtnText}>
                {isVip ? (subscription?.cancelAtPeriodEnd ? 'Resume VIP' : 'Manage') : 'Subscribe'}
              </Text>
            </Pressable>
          </View>

          <Text style={styles.subSectionLabel}>All purchases</Text>
          {loadingBilling ? (
            <View style={{ alignItems: 'center', paddingVertical: spacing.lg }}>
              <OrbitLoaderMini />
            </View>
          ) : purchases.length === 0 ? (
            <Text style={styles.emptyCopy}>No purchases yet.</Text>
          ) : (
            <View style={{ gap: spacing.xs }}>
              {purchases.map((p) => (
                <View key={p.id} style={styles.purchaseRow}>
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Text style={styles.purchaseTitle} numberOfLines={1}>
                      {labelForPurchase(p)}
                    </Text>
                    <Text style={styles.purchaseSub}>
                      {new Date(p.createdAt).toLocaleDateString()} · {p.status.toLowerCase()}
                    </Text>
                  </View>
                  <Text style={styles.purchaseAmount}>${(p.amountCents / 100).toFixed(2)}</Text>
                </View>
              ))}
            </View>
          )}
        </Section>

        {isClaimed ? (
          <Section
            title="Sign out"
            subtitle="Sign out on this device. Your account stays — log back in any time."
          >
            <Pressable
              onPress={handleSignOut}
              disabled={busy}
              style={({ pressed }) => [
                styles.dangerBtn,
                pressed && !busy ? styles.dangerBtnPressed : null,
                busy ? styles.dangerBtnDisabled : null,
              ]}
            >
              <LogOut color={colors.textPrimary} size={16} strokeWidth={2.25} />
              <Text style={styles.dangerBtnText}>Sign out</Text>
            </Pressable>
          </Section>
        ) : null}

        {isClaimed ? (
          <Section
            title="Danger zone"
            subtitle="Delete your account. Your trades remain in the historical record but the account is permanently disabled."
          >
            <Pressable
              onPress={handleDelete}
              disabled={busy}
              style={({ pressed }) => [
                styles.deleteBtn,
                pressed && !busy ? styles.deleteBtnPressed : null,
                busy ? styles.dangerBtnDisabled : null,
              ]}
            >
              <Trash2 color={colors.danger} size={16} strokeWidth={2.25} />
              <Text style={styles.deleteBtnText}>Delete my account</Text>
            </Pressable>
          </Section>
        ) : null}

        <Text style={styles.legal}>
          Stock Wars uses play money. 13+ only.{'\n'}support@stockwars.app
        </Text>
      </ScrollView>
    </View>
  );
}

function AccountSection({
  user,
  clerkUserLoaded,
}: {
  user: { username: string; email: string | null };
  clerkUserLoaded: boolean;
}) {
  const { user: clerkUser } = useUser();
  const api = useApi();
  const session = useSession();
  const router = useRouter();
  const [editingField, setEditingField] = useState<'username' | null>(null);
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Clerk's `useReverification` intercepts step-up auth errors and
  // surfaces the verification UI before retrying the wrapped action —
  // same shape the web settings page uses.
  const updateUsername = useReverification(async (nextUsername: string) => {
    if (!clerkUser) throw new Error('Clerk user not loaded');
    await clerkUser.update({ username: nextUsername });
  });

  async function commitUsername() {
    const trimmed = draft.trim();
    if (!trimmed || trimmed === user.username) {
      setEditingField(null);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await updateUsername(trimmed);
      await api.syncFromClerk();
      await session.reload();
      setEditingField(null);
    } catch (err) {
      console.error('[stockwars] username update failed', err);
      const message = err instanceof Error ? err.message : 'Could not change username.';
      setError(message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Section title="Account" subtitle="Username, email, and password.">
      <View>
        <View style={styles.fieldRow}>
          <View style={[styles.fieldIcon, { backgroundColor: colors.surfaceElev }]}>
            <User color={colors.textPrimary} size={16} strokeWidth={2.25} />
          </View>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={styles.fieldLabel}>Username</Text>
            {editingField === 'username' ? (
              <View style={styles.editRow}>
                <TextInput
                  value={draft}
                  onChangeText={setDraft}
                  style={styles.editInput}
                  autoCapitalize="none"
                  autoCorrect={false}
                  autoFocus
                />
              </View>
            ) : (
              <Text style={styles.fieldValue}>@{user.username}</Text>
            )}
          </View>
          {editingField === 'username' ? (
            <View style={{ flexDirection: 'row', gap: spacing.xs }}>
              <Pressable
                onPress={() => {
                  setEditingField(null);
                  setError(null);
                }}
                disabled={busy}
                style={styles.fieldActionBtn}
              >
                <Text style={styles.fieldActionMuted}>Cancel</Text>
              </Pressable>
              <Pressable
                onPress={commitUsername}
                disabled={busy}
                style={[styles.fieldActionBtn, styles.fieldActionPrimary]}
              >
                {busy ? (
                  <OrbitLoaderMini />
                ) : (
                  <Text style={styles.fieldActionPrimaryText}>Save</Text>
                )}
              </Pressable>
            </View>
          ) : (
            <Pressable
              onPress={() => {
                if (!clerkUserLoaded) return;
                setDraft(user.username);
                setEditingField('username');
              }}
              style={styles.fieldActionBtn}
            >
              <Text style={styles.fieldActionText}>Change</Text>
            </Pressable>
          )}
        </View>
        {editingField === 'username' && error ? (
          <Text style={styles.fieldError}>{error}</Text>
        ) : null}
      </View>

      <View style={styles.fieldRow}>
        <View style={[styles.fieldIcon, { backgroundColor: colors.surfaceElev }]}>
          <Mail color={colors.textPrimary} size={16} strokeWidth={2.25} />
        </View>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={styles.fieldLabel}>Email</Text>
          <Text style={styles.fieldValue} numberOfLines={1}>
            {user.email ?? 'No email — claim your account'}
          </Text>
        </View>
        <Pressable
          onPress={() => {
            if (!user.email) {
              router.push('/auth/sign-up');
              return;
            }
            Alert.alert(
              'Change email on the web',
              'Email changes require Clerk verification — open Stock Wars in your browser and head to Settings.',
            );
          }}
          style={styles.fieldActionBtn}
        >
          <Text style={styles.fieldActionText}>Change</Text>
        </Pressable>
      </View>

      <View style={styles.fieldRow}>
        <View style={[styles.fieldIcon, { backgroundColor: colors.surfaceElev }]}>
          <KeyRound color={colors.textPrimary} size={16} strokeWidth={2.25} />
        </View>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={styles.fieldLabel}>Password</Text>
          <Text style={styles.fieldValue}>••••••••</Text>
        </View>
        <Pressable
          onPress={async () => {
            // Defer the password reset flow to Clerk's hosted page —
            // same as the web. The dev's published Clerk instance
            // owns the email + verification UI; mobile just opens it.
            const acctPortal = clerkUser?.publicMetadata?.accountPortal;
            const fallback = 'https://stockwars.app/settings';
            const url = typeof acctPortal === 'string' && acctPortal ? acctPortal : fallback;
            await WebBrowser.openBrowserAsync(url);
          }}
          style={styles.fieldActionBtn}
        >
          <Text style={styles.fieldActionText}>Change</Text>
        </Pressable>
      </View>
    </Section>
  );
}

function Section({
  title,
  subtitle,
  children,
}: {
  title: string;
  subtitle?: string | null;
  children: React.ReactNode;
}) {
  return (
    <View style={styles.section}>
      <View style={styles.sectionHeader}>
        <Text style={styles.sectionTitle}>{title}</Text>
        {subtitle ? <Text style={styles.sectionSubtitle}>{subtitle}</Text> : null}
      </View>
      <View style={styles.sectionBody}>{children}</View>
    </View>
  );
}

function FieldRow({
  icon: Icon,
  label,
  value,
  disabled,
}: {
  icon: LucideIcon;
  label: string;
  value: string;
  disabled?: boolean;
}) {
  return (
    <View style={[styles.fieldRow, disabled ? { opacity: 0.55 } : null]}>
      <View style={[styles.fieldIcon, { backgroundColor: colors.surfaceElev }]}>
        <Icon color={colors.textPrimary} size={16} strokeWidth={2.25} />
      </View>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={styles.fieldLabel}>{label}</Text>
        <Text style={styles.fieldValue}>{value}</Text>
      </View>
    </View>
  );
}

function ToggleRow({
  icon: Icon,
  label,
  sub,
  value,
  onValueChange,
}: {
  icon: LucideIcon;
  label: string;
  sub?: string;
  value: boolean;
  onValueChange: (v: boolean) => void;
}) {
  return (
    <View style={styles.fieldRow}>
      <View style={[styles.fieldIcon, { backgroundColor: colors.surfaceElev }]}>
        <Icon color={colors.textPrimary} size={16} strokeWidth={2.25} />
      </View>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={styles.fieldLabel}>{label}</Text>
        {sub ? <Text style={styles.fieldSub}>{sub}</Text> : null}
      </View>
      <Switch
        value={value}
        onValueChange={onValueChange}
        trackColor={{ false: colors.surfaceElev, true: withAlpha(colors.primary, 0.6) }}
        thumbColor={value ? colors.primary : colors.textSecondary}
      />
    </View>
  );
}

function labelForPurchase(p: PurchaseRow): string {
  if (!p.packTier) return 'VIP subscription';
  const usd = (p.amountCents / 100).toFixed(2);
  return `$${usd} currency pack`;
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

  scroll: { padding: spacing.lg, gap: spacing.xl, paddingBottom: spacing['3xl'] },
  h1: { color: colors.textPrimary, fontSize: 34, fontWeight: '800', letterSpacing: -0.5 },

  section: { gap: spacing.md },
  sectionHeader: { gap: 4 },
  sectionTitle: { color: colors.textPrimary, fontSize: 20, fontWeight: '800' },
  sectionSubtitle: { color: colors.textSecondary, fontSize: 13, lineHeight: 18 },
  sectionBody: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    overflow: 'hidden',
  },
  sectionCopy: { color: colors.textSecondary, fontSize: 13, padding: spacing.md, lineHeight: 18 },
  subSectionLabel: {
    fontFamily: 'Menlo',
    fontSize: 10,
    letterSpacing: 0.6,
    textTransform: 'uppercase',
    color: colors.textSecondary,
    paddingHorizontal: spacing.md,
    marginTop: spacing.sm,
  },

  fieldRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.md,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
    minHeight: 60,
  },
  fieldIcon: {
    width: 32,
    height: 32,
    borderRadius: radius.full,
    alignItems: 'center',
    justifyContent: 'center',
  },
  fieldLabel: {
    color: colors.textSecondary,
    fontSize: 11,
    letterSpacing: 0.6,
    textTransform: 'uppercase',
  },
  fieldValue: { color: colors.textPrimary, fontSize: 14, fontWeight: '600', marginTop: 2 },
  fieldSub: { color: colors.textSecondary, fontSize: 12, marginTop: 2 },
  fieldError: {
    color: colors.danger,
    fontSize: 12,
    paddingHorizontal: spacing.md,
    paddingBottom: spacing.sm,
  },
  editRow: { marginTop: 4 },
  editInput: {
    backgroundColor: colors.surfaceElev,
    borderRadius: radius.sm,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xs,
    color: colors.textPrimary,
    fontSize: 14,
  },
  fieldActionBtn: {
    paddingHorizontal: spacing.md,
    paddingVertical: 6,
    borderRadius: radius.full,
    borderWidth: 1,
    borderColor: colors.border,
  },
  fieldActionText: { color: colors.textPrimary, fontWeight: '700', fontSize: 12 },
  fieldActionMuted: { color: colors.textSecondary, fontWeight: '700', fontSize: 12 },
  fieldActionPrimary: { backgroundColor: colors.primary, borderColor: colors.primary },
  fieldActionPrimaryText: { color: colors.background, fontWeight: '800', fontSize: 12 },

  unlockBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.xs,
    backgroundColor: colors.goldAccent,
    borderRadius: radius.md,
    paddingVertical: spacing.md,
    marginHorizontal: spacing.md,
    marginBottom: spacing.md,
    minHeight: 44,
  },
  unlockBtnPressed: { opacity: 0.9 },
  unlockBtnText: { color: colors.background, fontWeight: '800' },

  billingHero: {
    padding: spacing.md,
    gap: spacing.xs,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  vipBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: spacing.md,
    paddingVertical: 4,
    borderRadius: radius.full,
    backgroundColor: colors.surfaceElev,
    alignSelf: 'flex-start',
  },
  vipBadgeText: {
    color: colors.textSecondary,
    fontSize: 11,
    letterSpacing: 0.4,
    textTransform: 'uppercase',
    fontWeight: '700',
    fontFamily: 'Menlo',
  },
  vipBadgeTextActive: { color: colors.background },
  billingCopy: { color: colors.textSecondary, fontSize: 13, lineHeight: 18, marginTop: 4 },
  vipManageBtn: {
    marginTop: spacing.sm,
    backgroundColor: colors.primary,
    borderRadius: radius.md,
    paddingVertical: spacing.md,
    alignItems: 'center',
    minHeight: 44,
  },
  vipManageBtnPressed: { opacity: 0.9 },
  vipManageBtnText: { color: colors.background, fontWeight: '800' },

  emptyCopy: { color: colors.textSecondary, fontSize: 13, padding: spacing.md },
  purchaseRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: spacing.md,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.md,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  purchaseTitle: { color: colors.textPrimary, fontSize: 14, fontWeight: '600' },
  purchaseSub: { color: colors.textSecondary, fontSize: 12, marginTop: 2 },
  purchaseAmount: { color: colors.textPrimary, fontFamily: 'Menlo', fontSize: 13 },

  dangerBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    paddingVertical: spacing.md,
    minHeight: 48,
  },
  dangerBtnPressed: { backgroundColor: colors.surfaceElev },
  dangerBtnDisabled: { opacity: 0.5 },
  dangerBtnText: { color: colors.textPrimary, fontWeight: '700', fontSize: 14 },
  deleteBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    paddingVertical: spacing.md,
    minHeight: 48,
  },
  deleteBtnPressed: { backgroundColor: withAlpha(colors.danger, 0.08) },
  deleteBtnText: { color: colors.danger, fontWeight: '700', fontSize: 14 },

  legal: {
    textAlign: 'center',
    color: colors.textSecondary,
    fontSize: 12,
    lineHeight: 18,
    marginTop: spacing.md,
  },
});
