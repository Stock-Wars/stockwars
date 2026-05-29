import { useClerk, useReverification, useUser } from '@clerk/clerk-expo';
import {
  type PurchaseRow,
  type SubscriptionStatusResponse,
  formatDollars,
} from '@stockwars/api-client';
import { VIP_USERNAME_COLORS } from '@stockwars/config';
import { Stack, useRouter } from 'expo-router';
import {
  ChevronLeft,
  ChevronRight,
  Crown,
  KeyRound,
  LogOut,
  type LucideIcon,
  Mail,
  Trash2,
  User,
} from 'lucide-react-native';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { EditableAvatar } from '../../src/components/EditableAvatar';
import { NotificationsSection } from '../../src/components/NotificationsSection';
import { OrbitLoaderScreen } from '../../src/components/OrbitLoader';
import { StockWarsDots } from '../../src/components/StockWarsDots';
import { StyledUsername } from '../../src/components/StyledUsername';
import { VipPromptModal } from '../../src/components/VipPromptModal';
import { useApi } from '../../src/lib/api';
import { withAlpha } from '../../src/lib/colors';
import { haptics } from '../../src/lib/haptics';
import { openInAppCheckout } from '../../src/lib/in-app-checkout';
import { useSession } from '../../src/lib/session';
import { colors, radius, spacing } from '../../src/lib/theme';
import { useSafeBack } from '../../src/lib/use-safe-back';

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
  const onBack = useSafeBack();
  const api = useApi();
  const session = useSession();
  const { signOut } = useClerk();
  const { user: clerkUser } = useUser();

  const [subscription, setSubscription] = useState<SubscriptionStatusResponse | null>(null);
  const [purchases, setPurchases] = useState<PurchaseRow[]>([]);
  const [purchaseCursor, setPurchaseCursor] = useState<string | null>(null);
  const [loadingMorePurchases, setLoadingMorePurchases] = useState(false);
  const [loadingBilling, setLoadingBilling] = useState(true);
  const [busy, setBusy] = useState(false);
  const [vipPromptOpen, setVipPromptOpen] = useState(false);

  // Paginated billing history: first page shows 4 rows so the
  // section stays scannable even for whales with dozens of pack
  // purchases. "Load more" pulls the next 4 via cursor — the same
  // page size keeps the visible row count climbing in even steps
  // rather than dropping a big batch on the user.
  const PURCHASE_PAGE_SIZE = 4;

  const loadBilling = useCallback(async () => {
    setLoadingBilling(true);
    try {
      const [subRes, purchaseRes] = await Promise.all([
        api.getMySubscription().catch(() => ({ subscription: null })),
        api
          .getMyPurchases({ limit: PURCHASE_PAGE_SIZE })
          .catch(() => ({ items: [] as PurchaseRow[], nextCursor: null })),
      ]);
      setSubscription(subRes.subscription);
      setPurchases(purchaseRes.items);
      setPurchaseCursor(purchaseRes.nextCursor);
    } finally {
      setLoadingBilling(false);
    }
  }, [api]);

  const loadMorePurchases = useCallback(async () => {
    if (!purchaseCursor || loadingMorePurchases) return;
    setLoadingMorePurchases(true);
    try {
      const res = await api.getMyPurchases({
        limit: PURCHASE_PAGE_SIZE,
        cursor: purchaseCursor,
      });
      setPurchases((prev) => [...prev, ...res.items]);
      setPurchaseCursor(res.nextCursor);
    } catch (err) {
      console.warn('[stockwars] loadMorePurchases failed', err);
    } finally {
      setLoadingMorePurchases(false);
    }
  }, [api, purchaseCursor, loadingMorePurchases]);

  useEffect(() => {
    void loadBilling();
  }, [loadBilling]);

  if (session.state.kind !== 'ready') {
    return <OrbitLoaderScreen />;
  }
  const { user } = session.state;
  const isClaimed = user.accountClaimedAt !== null;
  const isVip = user.isVip;

  function handleSwitchAccount() {
    haptics.tap();
    // Push to the dedicated page — no sign-out yet. The sign-out is
    // atomic with the new sign-in inside `/auth/sign-in`, so back-
    // navigation from anywhere in this flow returns the user to
    // their original session.
    router.push('/settings/switch-account');
  }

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
      setVipPromptOpen(true);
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
        <Pressable onPress={onBack} hitSlop={10} style={styles.chromeBtn}>
          <ChevronLeft color={colors.textPrimary} size={26} strokeWidth={2.25} />
        </Pressable>
        <Text style={styles.chromeTitle}>Settings</Text>
        <View style={styles.chromeBtn} />
      </View>
      <ScrollView contentContainerStyle={styles.scroll}>
        <Text style={styles.h1}>Settings</Text>

        <AccountSection user={user} clerkUserLoaded={Boolean(clerkUser)} />

        <Section title="VIP customization" subtitle={isVip ? null : 'VIP only · unlock'}>
          {isVip ? (
            <VipCustomization
              user={user}
              isVip={isVip}
              onChange={() => void session.reload()}
              onLockedTap={() => setVipPromptOpen(true)}
            />
          ) : (
            <>
              <FieldRow icon={Crown} label="Profile picture" value="Web only this drop" disabled />
              <Text style={styles.sectionCopy}>
                Click Edit on any stock to upload a custom tile, pick a color palette + display-name
                font, or toggle the verified checkmark.
              </Text>
              <Pressable
                onPress={() => setVipPromptOpen(true)}
                style={({ pressed }) => [
                  styles.unlockBtn,
                  pressed ? styles.unlockBtnPressed : null,
                ]}
              >
                <Crown color={colors.background} size={16} strokeWidth={2.5} />
                <Text style={styles.unlockBtnText}>Unlock VIP</Text>
              </Pressable>
            </>
          )}
        </Section>

        <NotificationsSection />

        <Section title="Billing" subtitle="VIP subscription and purchase history.">
          <View style={styles.billingHero}>
            <View style={[styles.vipBadge, isVip ? styles.vipBadgeActive : null]}>
              <Crown color={isVip ? '#FFFFFF' : colors.textSecondary} size={14} strokeWidth={2.5} />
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

          <Text style={styles.subSectionLabel}>Recent purchases</Text>
          {loadingBilling ? (
            <View style={{ alignItems: 'center', paddingVertical: spacing.lg }}>
              <StockWarsDots size="md" />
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
              {purchaseCursor ? (
                <Pressable
                  onPress={() => void loadMorePurchases()}
                  disabled={loadingMorePurchases}
                  style={({ pressed }) => [
                    styles.loadMoreBtn,
                    pressed && !loadingMorePurchases ? styles.loadMoreBtnPressed : null,
                    loadingMorePurchases ? styles.loadMoreBtnBusy : null,
                  ]}
                  accessibilityRole="button"
                  accessibilityLabel="Load more purchases"
                >
                  {loadingMorePurchases ? (
                    <StockWarsDots size="sm" />
                  ) : (
                    <Text style={styles.loadMoreBtnText}>Load more</Text>
                  )}
                </Pressable>
              ) : null}
            </View>
          )}
        </Section>

        <Section title="Safety">
          <NavRow
            label="Blocked users"
            sub="Hide stocks and comments from accounts you've blocked"
            onPress={() => router.push('/settings/blocked')}
          />
          <NavRow
            label="My reports"
            sub="See the status of moderation reports you've filed"
            onPress={() => router.push('/settings/reports')}
          />
        </Section>

        {isClaimed ? (
          <Section
            title="Switch account"
            subtitle="Sign in to a different account, or add a new one."
          >
            <NavRow
              label="Switch account"
              sub="Sign in to a different account, or add a new one"
              onPress={handleSwitchAccount}
            />
          </Section>
        ) : null}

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
      <VipPromptModal visible={vipPromptOpen} onClose={() => setVipPromptOpen(false)} />
    </View>
  );
}

function VipCustomization({
  user,
  isVip,
  onChange,
  onLockedTap,
}: {
  user: {
    vipUsernameColor: string | null;
    username: string;
    profileImageUrl: string | null;
  };
  isVip: boolean;
  onChange: () => void;
  onLockedTap: () => void;
}) {
  const api = useApi();
  const [color, setColor] = useState<string | null>(user.vipUsernameColor);
  const [error, setError] = useState<string | null>(null);
  const [profileImageUrl, setProfileImageUrl] = useState<string | null>(user.profileImageUrl);
  // Tracks the most recent picked color so out-of-order API
  // responses don't revert the preview to a stale value when the
  // user taps swatches faster than the network round-trip.
  const pickTokenRef = useRef(0);
  const latestColorRef = useRef<string | null>(user.vipUsernameColor);

  async function pickColor(next: string | null) {
    pickTokenRef.current += 1;
    const token = pickTokenRef.current;
    latestColorRef.current = next;
    setColor(next);
    setError(null);
    haptics.selection();
    try {
      // Glow has been removed but we keep the column on the user
      // row idle (no client-side effect). The patch only sends color.
      await api.patchMyCosmetics({ vipUsernameColor: next });
      if (token === pickTokenRef.current) onChange();
    } catch (err) {
      console.warn('[stockwars] vipUsernameColor patch failed', err);
      // Only revert if no newer pick has happened — otherwise the
      // user's most recent intent should win regardless of which
      // earlier request failed.
      if (token === pickTokenRef.current) {
        setColor(latestColorRef.current);
        setError("Couldn't save color — try again.");
      }
    }
  }

  return (
    <View style={{ gap: spacing.md }}>
      <View style={styles.vipPreviewCard}>
        <Text style={styles.vipPreviewLabel}>Profile picture</Text>
        <View style={styles.vipAvatarRow}>
          <EditableAvatar
            username={user.username}
            imageUrl={profileImageUrl}
            isVip={isVip}
            size={72}
            onUploaded={(url) => {
              setProfileImageUrl(url);
              onChange();
            }}
            onLockedTap={onLockedTap}
          />
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={styles.vipPreviewAvatarHint}>
              Tap to upload a new photo. Square crops work best.
            </Text>
          </View>
        </View>

        <View style={styles.vipPreviewDivider} />

        <Text style={styles.vipPreviewLabel}>Live preview</Text>
        <View style={styles.vipPreviewStage}>
          <StyledUsername
            username={user.username}
            cosmetics={{ vipUsernameColor: color }}
            style={styles.vipPreviewUsername}
          />
        </View>
        <Text style={styles.vipPreviewHint}>
          {color
            ? 'This is how your handle renders everywhere — comments, leaderboards, profile.'
            : 'Pick a color to style your handle across the app.'}
        </Text>
      </View>

      <View>
        <Text style={styles.subSectionLabel}>Username color</Text>
        <View style={styles.swatchGrid}>
          <Pressable
            onPress={() => void pickColor(null)}
            style={[styles.swatchReset, color === null ? styles.swatchActive : null]}
            accessibilityLabel="Default color"
          >
            <Text style={styles.swatchResetLabel}>Default</Text>
          </Pressable>
          {VIP_USERNAME_COLORS.map((c) => {
            const isActive = color === c;
            const isFx = c.startsWith('fx:');
            // Render an explicit inner <View> with all swatch styling
            // inlined as a single object literal (no merge array, no
            // referenced StyleSheet entries). The merged-array path
            // was dropping the backgroundColor on the new arch on
            // basics, leaving them as the dark surface. This pattern
            // is unambiguous to the bridge.
            return (
              <Pressable
                key={c}
                onPress={() => void pickColor(c)}
                hitSlop={4}
                accessibilityLabel={`Pick ${c}`}
              >
                <View
                  style={{
                    width: 40,
                    height: 40,
                    borderRadius: 20,
                    borderWidth: 2,
                    // Two pixels of textPrimary border when active is
                    // enough of a visual cue. The previous version
                    // also scaled the swatch up 8% via `transform`,
                    // but RN's `_validateTransforms` crashed with
                    // "forEach of null" when the conditional flipped
                    // back to a falsy value on the new architecture
                    // — the bridge serialized the diff as `transform:
                    // null` and choked. Skipping transform entirely
                    // sidesteps the bug.
                    borderColor: isActive ? colors.textPrimary : 'transparent',
                    backgroundColor: isFx ? '#0A0E1A' : c,
                    alignItems: 'center',
                    justifyContent: 'center',
                    overflow: 'hidden',
                  }}
                >
                  {isFx ? (
                    <StyledUsername
                      username=""
                      prefix="@"
                      cosmetics={{ vipUsernameColor: c }}
                      style={styles.swatchFxText}
                    />
                  ) : null}
                </View>
              </Pressable>
            );
          })}
        </View>
      </View>

      <Text style={styles.sectionCopy}>
        Profile picture, custom stock tiles, and display-name fonts live on web this drop.
      </Text>

      {error ? <Text style={styles.error}>{error}</Text> : null}
    </View>
  );
}

function AccountSection({
  user,
  clerkUserLoaded,
}: {
  user: { username: string; email: string | null; vipUsernameColor: string | null };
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
              <StyledUsername username={user.username} cosmetics={user} style={styles.fieldValue} />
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
                  <StockWarsDots size="md" tone="onLime" />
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
            {user.email ?? 'No email — sign up to save your progress'}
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
            await openInAppCheckout(url);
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

function NavRow({
  label,
  sub,
  onPress,
}: {
  label: string;
  sub?: string;
  onPress: () => void;
}) {
  return (
    <Pressable
      onPress={() => {
        haptics.light();
        onPress();
      }}
      style={({ pressed }) => [styles.navRow, pressed ? styles.navRowPressed : null]}
      accessibilityRole="button"
    >
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={styles.navRowLabel}>{label}</Text>
        {sub ? <Text style={styles.navRowSub}>{sub}</Text> : null}
      </View>
      <ChevronRight color={colors.textSecondary} size={16} strokeWidth={2.25} />
    </Pressable>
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

  // Long-form settings content caps at 720 px on tablet so the
  // copy stays readable instead of stretching across a 1024 px
  // iPad in landscape. `alignSelf: stretch` is the default, so
  // dropping `maxWidth` on phones gives full-width naturally.
  scroll: {
    padding: spacing.lg,
    gap: spacing.xl,
    paddingBottom: spacing['3xl'],
    width: '100%',
    maxWidth: 720,
    alignSelf: 'center',
  },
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
  error: { color: colors.danger, fontSize: 12, paddingHorizontal: spacing.md },

  vipPreviewCard: {
    backgroundColor: colors.background,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.xl,
    margin: spacing.md,
    marginBottom: 0,
    alignItems: 'center',
    gap: spacing.sm,
    overflow: 'visible',
  },
  vipPreviewLabel: {
    fontFamily: 'Menlo',
    fontSize: 10,
    letterSpacing: 0.6,
    textTransform: 'uppercase',
    color: colors.textSecondary,
    alignSelf: 'flex-start',
  },
  vipPreviewStage: {
    height: 88,
    minHeight: 88,
    minWidth: 220,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: spacing.lg,
  },
  vipPreviewUsername: { fontSize: 30, fontWeight: '800', fontFamily: 'Menlo' },
  vipAvatarRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    alignSelf: 'stretch',
    paddingTop: spacing.xs,
  },
  vipPreviewAvatarHint: {
    color: colors.textSecondary,
    fontSize: 12,
    lineHeight: 16,
  },
  vipPreviewDivider: {
    alignSelf: 'stretch',
    height: StyleSheet.hairlineWidth,
    backgroundColor: colors.border,
    marginVertical: spacing.sm,
  },
  vipPreviewHint: {
    color: colors.textSecondary,
    fontSize: 12,
    textAlign: 'center',
    lineHeight: 16,
  },

  swatchGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    paddingHorizontal: spacing.md,
    paddingTop: spacing.sm,
  },
  swatchFxText: {
    fontSize: 24,
    fontWeight: '800',
    fontFamily: 'Menlo',
  },
  swatchActive: {
    borderColor: colors.textPrimary,
  },
  swatchReset: {
    paddingHorizontal: spacing.md,
    height: 32,
    borderRadius: radius.full,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surfaceElev,
    alignItems: 'center',
    justifyContent: 'center',
  },
  swatchResetLabel: {
    fontFamily: 'Menlo',
    fontSize: 10,
    letterSpacing: 0.6,
    textTransform: 'uppercase',
    color: colors.textPrimary,
    fontWeight: '700',
  },

  subSectionLabel: {
    fontFamily: 'Menlo',
    fontSize: 10,
    letterSpacing: 0.6,
    textTransform: 'uppercase',
    color: colors.textSecondary,
    paddingHorizontal: spacing.md,
    marginTop: spacing.sm,
  },

  navRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.md,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
    minHeight: 56,
  },
  navRowPressed: { backgroundColor: withAlpha(colors.primary, 0.05) },
  navRowLabel: { color: colors.textPrimary, fontSize: 14, fontWeight: '600' },
  navRowSub: { color: colors.textSecondary, fontSize: 12, marginTop: 2 },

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
  vipBadgeTextActive: { color: '#FFFFFF' },
  vipBadgeActive: {
    backgroundColor: withAlpha(colors.primary, 0.18),
    borderWidth: 1,
    borderColor: withAlpha(colors.primary, 0.5),
  },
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

  loadMoreBtn: {
    alignSelf: 'center',
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
    borderRadius: radius.full,
    backgroundColor: colors.surfaceElev,
    borderWidth: 1,
    borderColor: colors.border,
    marginTop: spacing.sm,
    minWidth: 120,
    alignItems: 'center',
    justifyContent: 'center',
  },
  loadMoreBtnPressed: { borderColor: withAlpha(colors.primary, 0.5) },
  loadMoreBtnBusy: { opacity: 0.6 },
  loadMoreBtnText: {
    color: colors.textPrimary,
    fontFamily: 'Menlo',
    fontSize: 12,
    fontWeight: '700',
    letterSpacing: 0.4,
    textTransform: 'uppercase',
  },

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
