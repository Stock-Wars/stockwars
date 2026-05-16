import type { NotificationDTO, NotificationKind } from '@stockwars/api-client';
import { useRouter } from 'expo-router';
import {
  AtSign,
  BadgeCheck,
  Bell,
  CircleDollarSign,
  Heart,
  type LucideIcon,
  MessageCircle,
  Sparkles,
  TrendingUp,
} from 'lucide-react-native';
import { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Pressable,
  RefreshControl,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { Header } from '../../src/components/Header';
import { Skeleton } from '../../src/components/Skeleton';
import { useApi } from '../../src/lib/api';
import { withAlpha } from '../../src/lib/colors';
import { useNotificationsLive } from '../../src/lib/socket';
import { colors, radius, spacing } from '../../src/lib/theme';

type State = {
  items: NotificationDTO[];
  loading: boolean;
  refreshing: boolean;
  error: string | null;
  unreadCount: number;
};

/**
 * Alerts tab. Wires the existing /api/notifications endpoint plus the
 * `notification:new` socket on the `/notifications` namespace — same
 * shape as web's NotificationBell. Tapping an alert marks it read +
 * deep-links to the relevant surface.
 */
export default function AlertsTab() {
  const api = useApi();
  const router = useRouter();
  const [state, setState] = useState<State>({
    items: [],
    loading: true,
    refreshing: false,
    error: null,
    unreadCount: 0,
  });

  const load = useCallback(
    async (mode: 'initial' | 'refresh') => {
      setState((prev) => ({
        ...prev,
        loading: mode === 'initial' ? true : prev.loading,
        refreshing: mode === 'refresh',
        error: null,
      }));
      try {
        const res = await api.listNotifications({ limit: 50 });
        setState({
          items: res.notifications,
          loading: false,
          refreshing: false,
          error: null,
          unreadCount: res.unreadCount,
        });
      } catch (err) {
        console.error('[stockwars] notifications load failed', err);
        setState((prev) => ({
          ...prev,
          loading: false,
          refreshing: false,
          error: 'Could not load alerts.',
        }));
      }
    },
    [api],
  );

  useEffect(() => {
    void load('initial');
  }, [load]);

  useNotificationsLive((n) => {
    setState((prev) => {
      if (prev.items.some((i) => i.id === n.id)) return prev;
      return {
        ...prev,
        items: [n, ...prev.items],
        unreadCount: prev.unreadCount + (n.readAt ? 0 : 1),
      };
    });
  });

  async function handleTap(n: NotificationDTO) {
    if (!n.readAt) {
      try {
        await api.markNotificationsRead([n.id]);
      } catch (err) {
        console.warn('[stockwars] mark read failed', err);
      }
      setState((prev) => ({
        ...prev,
        items: prev.items.map((i) =>
          i.id === n.id ? { ...i, readAt: new Date().toISOString() } : i,
        ),
        unreadCount: Math.max(0, prev.unreadCount - 1),
      }));
    }
    const target = notificationTarget(n);
    if (target) router.push(target);
  }

  async function handleMarkAll() {
    try {
      await api.markNotificationsRead('all');
    } catch (err) {
      console.warn('[stockwars] mark all read failed', err);
      return;
    }
    setState((prev) => ({
      ...prev,
      items: prev.items.map((i) => ({
        ...i,
        readAt: i.readAt ?? new Date().toISOString(),
      })),
      unreadCount: 0,
    }));
  }

  return (
    <View style={styles.root}>
      <Header title="Alerts" />
      <View style={styles.toolbar}>
        <View>
          <Text style={styles.h1}>Alerts</Text>
          {state.unreadCount > 0 ? (
            <Text style={styles.unread}>{state.unreadCount} unread</Text>
          ) : null}
        </View>
        {state.unreadCount > 0 ? (
          <Pressable onPress={handleMarkAll} style={styles.markAllBtn} accessibilityRole="button">
            <Text style={styles.markAllText}>Mark all read</Text>
          </Pressable>
        ) : null}
      </View>
      {state.loading && state.items.length === 0 ? (
        <View style={styles.skeletonBody}>
          {[0, 1, 2, 3].map((i) => (
            <Skeleton key={i} width="100%" height={72} radius="md" />
          ))}
        </View>
      ) : state.error && state.items.length === 0 ? (
        <View style={styles.center}>
          <Text style={styles.errorText}>{state.error}</Text>
          <Pressable onPress={() => void load('initial')} style={styles.retryBtn}>
            <Text style={styles.retryText}>Retry</Text>
          </Pressable>
        </View>
      ) : (
        <FlatList
          data={state.items}
          keyExtractor={(n) => n.id}
          renderItem={({ item }) => (
            <NotificationRow notification={item} onPress={() => handleTap(item)} />
          )}
          ItemSeparatorComponent={() => <View style={{ height: spacing.xs }} />}
          contentContainerStyle={styles.listContent}
          refreshControl={
            <RefreshControl
              refreshing={state.refreshing}
              onRefresh={() => load('refresh')}
              tintColor={colors.primary}
              colors={[colors.primary]}
            />
          }
          ListEmptyComponent={
            <View style={styles.empty}>
              <Bell color={colors.textSecondary} size={32} strokeWidth={1.5} />
              <Text style={styles.emptyTitle}>Quiet for now.</Text>
              <Text style={styles.emptyCopy}>Come back later — your stocks are still cooking.</Text>
            </View>
          }
        />
      )}
    </View>
  );
}

function NotificationRow({
  notification,
  onPress,
}: {
  notification: NotificationDTO;
  onPress: () => void;
}) {
  const Icon = iconForKind(notification.kind);
  const unread = !notification.readAt;
  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => [
        styles.row,
        unread ? styles.rowUnread : null,
        pressed ? styles.rowPressed : null,
      ]}
    >
      <View style={[styles.iconWrap, unread ? styles.iconWrapUnread : null]}>
        <Icon color={unread ? colors.primary : colors.textSecondary} size={18} strokeWidth={2.25} />
      </View>
      <View style={styles.rowBody}>
        <Text style={styles.rowTitle} numberOfLines={2}>
          {humanLabel(notification)}
        </Text>
        <Text style={styles.rowTime}>{relativeTime(notification.createdAt)}</Text>
      </View>
      {unread ? <View style={styles.unreadDot} /> : null}
    </Pressable>
  );
}

function iconForKind(kind: NotificationKind): LucideIcon {
  switch (kind) {
    case 'COMMENT_ON_HELD_STOCK':
    case 'REPLY_TO_YOUR_COMMENT':
    case 'REACTION_ON_YOUR_COMMENT':
      return MessageCircle;
    case 'BUY_ON_YOUR_STOCK':
    case 'SELL_ON_YOUR_STOCK':
      return TrendingUp;
    case 'LIKE_ON_YOUR_STOCK':
      return Heart;
    case 'REFERRAL_PAID':
      return CircleDollarSign;
    case 'LEADERBOARD_RANK_TRADER':
    case 'LEADERBOARD_RANK_CREATOR':
    case 'LEADERBOARD_RANK_STOCK':
      return Sparkles;
    case 'BADGE_EARNED':
    case 'ROLE_CHANGED':
      return BadgeCheck;
    case 'BALANCE_ADJUSTED':
      return CircleDollarSign;
    default:
      return AtSign;
  }
}

function humanLabel(n: NotificationDTO): string {
  // Server already supplies the user-facing `preview` on most kinds.
  // Fall back to a generic per-kind line so we never render an empty
  // row.
  if (n.preview) return n.preview;
  const actor = n.actorName ?? 'someone';
  const ticker = n.stockTicker ? `$${n.stockTicker}` : 'your stock';
  switch (n.kind) {
    case 'BUY_ON_YOUR_STOCK':
      return `${actor} bought ${ticker}.`;
    case 'SELL_ON_YOUR_STOCK':
      return `${actor} sold ${ticker}.`;
    case 'LIKE_ON_YOUR_STOCK':
      return `${actor} liked ${ticker}.`;
    case 'COMMENT_ON_HELD_STOCK':
      return `${actor} commented on ${ticker}.`;
    case 'REPLY_TO_YOUR_COMMENT':
      return `${actor} replied to your comment.`;
    case 'REACTION_ON_YOUR_COMMENT':
      return `${actor} reacted to your comment.`;
    case 'REFERRAL_PAID':
      return 'Referral bonus paid.';
    case 'LEADERBOARD_RANK_TRADER':
    case 'LEADERBOARD_RANK_CREATOR':
    case 'LEADERBOARD_RANK_STOCK':
      return 'You hit a leaderboard.';
    case 'BADGE_EARNED':
      return 'You earned a badge.';
    default:
      return 'New activity.';
  }
}

function notificationTarget(n: NotificationDTO): string | null {
  if (n.stockTicker) return `/s/${encodeURIComponent(n.stockTicker)}`;
  if (
    n.actorName &&
    (n.kind === 'REPLY_TO_YOUR_COMMENT' || n.kind === 'REACTION_ON_YOUR_COMMENT')
  ) {
    return `/u/${encodeURIComponent(n.actorName)}`;
  }
  return null;
}

function relativeTime(iso: string): string {
  const diff = (Date.now() - new Date(iso).getTime()) / 1000;
  if (diff < 60) return 'just now';
  if (diff < 3600) return `${Math.floor(diff / 60)}m`;
  if (diff < 86_400) return `${Math.floor(diff / 3600)}h`;
  return `${Math.floor(diff / 86_400)}d`;
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.background },
  toolbar: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.lg,
    paddingBottom: spacing.md,
  },
  h1: { color: colors.textPrimary, fontSize: 28, fontWeight: '800', letterSpacing: -0.5 },
  unread: { fontFamily: 'Menlo', fontSize: 12, color: colors.primary, marginTop: 4 },
  markAllBtn: {
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderRadius: radius.full,
  },
  markAllText: { fontFamily: 'Menlo', fontSize: 11, color: colors.textPrimary, letterSpacing: 0.6 },

  listContent: { paddingHorizontal: spacing.lg, paddingBottom: spacing['2xl'] },

  skeletonBody: { padding: spacing.lg, gap: spacing.sm },

  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.md,
    minHeight: 64,
  },
  rowUnread: { borderColor: withAlpha(colors.primary, 0.45) },
  rowPressed: { borderColor: withAlpha(colors.primary, 0.7) },
  iconWrap: {
    width: 36,
    height: 36,
    borderRadius: radius.full,
    backgroundColor: colors.surfaceElev,
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconWrapUnread: { backgroundColor: withAlpha(colors.primary, 0.12) },
  rowBody: { flex: 1, minWidth: 0, gap: 2 },
  rowTitle: { color: colors.textPrimary, fontSize: 14, lineHeight: 20 },
  rowTime: { fontFamily: 'Menlo', fontSize: 11, color: colors.textSecondary },
  unreadDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: colors.primary,
  },

  empty: { alignItems: 'center', gap: spacing.sm, padding: spacing['2xl'] },
  emptyTitle: { color: colors.textPrimary, fontSize: 18, fontWeight: '700' },
  emptyCopy: { color: colors.textSecondary, fontSize: 14, textAlign: 'center' },

  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: spacing.md },
  errorText: { color: colors.textSecondary },
  retryBtn: {
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
    borderRadius: radius.md,
  },
  retryText: { color: colors.textPrimary, fontWeight: '600' },
});
