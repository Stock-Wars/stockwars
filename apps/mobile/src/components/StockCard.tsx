import { type DiscoveryItem, formatDollars, formatPrice } from '@stockwars/api-client';
import { useRouter } from 'expo-router';
import { Eye, Flame } from 'lucide-react-native';
import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { withAlpha } from '../lib/colors';
import { siteOrigin } from '../lib/site-origin';
import { colors, radius, spacing } from '../lib/theme';
import { ChangeBadge } from './ChangeBadge';
import { LikeButton } from './LikeButton';
import { ShareButton } from './ShareButton';
import { StockImage, stockNameColor } from './StockImage';
import { VerifiedCheckmark } from './VerifiedCheckmark';

type Props = {
  item: DiscoveryItem;
  onPress?: () => void;
};

/**
 * Native port of apps/web's StockCard. Same information hierarchy:
 *
 *   Row 1: 56px logo · display name + $ticker / @creator · trending /
 *          listed pills
 *   Row 2: Price (lime mono) · 24h change badge
 *   Row 3: 24h volume · holder count
 *   Row 4 (footer): like icon + count · viewer count
 *
 * No like-toggle action here yet — Phase 2 keeps the card a passive
 * read surface and routes likes to the stock detail screen. Adding
 * a real `LikeButton` is a follow-on once the dedicated like endpoint
 * has the optimistic-state plumbing the web uses.
 */
export function StockCard({ item, onPress }: Props) {
  const router = useRouter();
  // Local copy of viewerLiked + likeCount so the heart toggles
  // instantly from the preview without waiting for the parent
  // Markets list to refetch. The discovery feed re-fetches on
  // pull-to-refresh which then reconciles with server truth.
  const [liked, setLiked] = useState(item.viewerLiked);
  const [likeCount, setLikeCount] = useState(item.likeCount);
  if (item.viewerLiked !== liked && item.viewerLiked !== undefined) {
    // Server-side reload landed with a new value — accept it.
    setLiked(item.viewerLiked);
    setLikeCount(item.likeCount);
  }
  const tintedName = stockNameColor({
    customImageUrl: item.customImageUrl,
    customColorPrimary: item.customColorPrimary,
    customColorAccent: item.customColorAccent,
  });
  const shareUrl = `${siteOrigin()}/s/${encodeURIComponent(item.ticker)}`;
  return (
    <View style={styles.cardWrap}>
      {/* Share button is absolutely positioned in the card's
          top-right so its tap zone is outside the Pressable's. */}
      <View style={styles.shareSlot} pointerEvents="box-none">
        <ShareButton
          message={{
            context: 'stock',
            data: {
              ticker: item.ticker,
              change24hBps: item.change24hBps,
              url: shareUrl,
            },
          }}
        />
      </View>
      <Pressable
        onPress={() => {
          onPress?.();
          router.push(`/s/${encodeURIComponent(item.ticker)}`);
        }}
        style={({ pressed }) => [styles.card, pressed ? styles.cardPressed : null]}
        accessibilityRole="button"
        accessibilityLabel={`${item.displayName} ${item.ticker}`}
      >
        <View style={styles.headerRow}>
          <StockImage
            ticker={item.ticker}
            customImageUrl={item.customImageUrl}
            customColorPrimary={item.customColorPrimary}
            customColorAccent={item.customColorAccent}
            size={56}
          />
          <View style={styles.titleCol}>
            <Text
              style={[styles.name, tintedName ? { color: tintedName } : null]}
              numberOfLines={2}
            >
              {item.displayName}
            </Text>
            <View style={styles.metaRow}>
              <Text style={styles.meta} numberOfLines={1}>
                ${item.ticker}
              </Text>
              {item.isVerified ? <VerifiedCheckmark size={14} /> : null}
              <Text style={styles.metaDim}>·</Text>
              <Text
                style={styles.metaLink}
                onPress={(e) => {
                  // Stop the parent card press so tapping the username
                  // routes to the creator's profile instead of opening
                  // the stock — mirrors web's nested role="link".
                  e.stopPropagation();
                  router.push(`/u/${encodeURIComponent(item.creatorUsername)}`);
                }}
                suppressHighlighting
                numberOfLines={1}
              >
                @{item.creatorUsername}
              </Text>
            </View>
            {item.isTrending || item.listedAt ? (
              <View style={styles.badgeRow}>
                {item.isTrending ? (
                  <View style={[styles.badge, styles.trending]}>
                    <Flame size={9} color={colors.primary} strokeWidth={2.25} />
                    <Text style={[styles.badgeText, { color: colors.primary }]}>Trending</Text>
                  </View>
                ) : null}
                {item.listedAt ? (
                  <View style={[styles.badge, styles.listed]}>
                    <Text style={[styles.badgeText, { color: colors.goldAccent }]}>Listed</Text>
                  </View>
                ) : null}
              </View>
            ) : null}
          </View>
        </View>

        <View style={styles.priceRow}>
          <View>
            <Text style={styles.dim}>Price</Text>
            <Text style={styles.price}>{formatPrice(item.currentPriceCentiCents)}</Text>
          </View>
          <ChangeBadge bps={item.change24hBps} />
        </View>

        <View style={styles.statsRow}>
          <View style={styles.statCell}>
            <Text style={styles.dim}>24h volume</Text>
            <Text style={styles.stat}>{formatDollars(item.volume24hCents, { compact: true })}</Text>
          </View>
          <View style={styles.statCell}>
            <Text style={styles.dim}>Holders</Text>
            <Text style={styles.stat}>{item.holders}</Text>
          </View>
        </View>

        <View style={styles.footer}>
          <LikeButton
            stockId={item.stockId}
            liked={liked}
            count={likeCount}
            onUpdated={({ liked: nl, count: nc }) => {
              setLiked(nl);
              setLikeCount(nc);
            }}
          />
          <View style={styles.footerLeft}>
            <Eye size={12} color={colors.textSecondary} strokeWidth={2.25} />
            <Text style={styles.footerText}>{item.viewerCount}</Text>
          </View>
        </View>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  cardWrap: { position: 'relative' },
  shareSlot: {
    position: 'absolute',
    top: 12,
    right: 12,
    zIndex: 10,
  },
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.lg,
    gap: spacing.md,
  },
  cardPressed: { borderColor: withAlpha(colors.primary, 0.5), transform: [{ scale: 0.99 }] },

  headerRow: { flexDirection: 'row', gap: spacing.md, alignItems: 'flex-start' },
  titleCol: { flex: 1, minWidth: 0, gap: 2 },
  name: { color: colors.textPrimary, fontSize: 20, fontWeight: '800', lineHeight: 24 },
  meta: { color: colors.textPrimary, fontSize: 12, fontFamily: 'Menlo' },
  metaRow: { flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 4, flexShrink: 1 },
  metaDim: { color: colors.textSecondary, fontFamily: 'Menlo', fontSize: 12 },
  metaLink: { color: colors.textSecondary, fontWeight: '600', fontSize: 12, flexShrink: 1 },

  badgeRow: { flexDirection: 'row', gap: spacing.xs, marginTop: 4 },
  badge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: spacing.xs,
    paddingVertical: 2,
    borderRadius: radius.full,
  },
  trending: {
    backgroundColor: withAlpha(colors.primary, 0.1),
    borderWidth: 1,
    borderColor: withAlpha(colors.primary, 0.3),
  },
  listed: { backgroundColor: withAlpha(colors.goldAccent, 0.2) },
  badgeText: {
    fontFamily: 'Menlo',
    fontSize: 9,
    letterSpacing: 0.6,
    textTransform: 'uppercase',
    fontWeight: '700',
  },

  priceRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-end',
  },
  dim: {
    fontFamily: 'Menlo',
    fontSize: 10,
    letterSpacing: 0.6,
    textTransform: 'uppercase',
    color: colors.textSecondary,
  },
  price: {
    fontFamily: 'Menlo',
    fontSize: 20,
    color: colors.primary,
    fontWeight: '700',
    marginTop: 2,
  },

  statsRow: { flexDirection: 'row', gap: spacing.lg },
  statCell: { flex: 1 },
  stat: { fontFamily: 'Menlo', fontSize: 13, color: colors.textPrimary, marginTop: 2 },

  footer: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingTop: spacing.md,
    borderTopWidth: 1,
    borderTopColor: withAlpha(colors.border, 0.5),
  },
  footerLeft: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  footerText: {
    fontFamily: 'Menlo',
    fontSize: 11,
    color: colors.textSecondary,
  },
});
