import { type DiscoveryItem, formatDollars, formatPrice } from '@stockwars/api-client';
import { useRouter } from 'expo-router';
import { Eye, Flame } from 'lucide-react-native';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { withAlpha } from '../lib/colors';
import { haptics } from '../lib/haptics';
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
 * Mobile port of the web's `StockCard` — visual and structural parity:
 *   - Neutral surface + border (no per-stock tint on the chrome —
 *     brand color lives in the StockImage and the optional display-name
 *     hue, not the card edge).
 *   - Fixed minimum height (288 px) so a row of cards in the markets
 *     feed reads as a grid instead of a jagged stack — short cards
 *     (no badges, no trending, etc.) pad up to match the tallest one.
 *   - Footer pinned to the bottom via `flex: 1` on the body so price
 *     + stats float at their natural height and the like / view row
 *     sits flush with the hairline.
 *   - Display name at 24 px / bold, sized to mirror the web's `text-2xl`.
 *
 * Layout mirrors `apps/web/src/components/stocks/StockCard.tsx` 1:1:
 *   row 1: 56 px logo + display name + ticker / @creator meta line
 *          with badges right-aligned inside the same line.
 *   row 2: Price (lime mono) + 24 h change.
 *   row 3: 24 h volume · holders (label/value 2-col grid).
 *   footer: like + view count, separated from the body by a hairline.
 */
export function StockCard({ item, onPress }: Props) {
  const router = useRouter();
  // No local liked/likeCount mirror — the cross-component
  // like-store (see `lib/like-store.ts` + LikeButton) is the
  // single source of truth across every mounted heart for this
  // stock. Holding a mirror here was actively breaking the sync:
  // a stale `item.viewerLiked` from the discovery cache would
  // reset the card's state on every re-render, fighting the
  // store's optimistic update from a like fired on the detail
  // page.
  const tintedName = stockNameColor({
    customImageUrl: item.customImageUrl,
    customColorPrimary: item.customColorPrimary,
    customColorAccent: item.customColorAccent,
  });
  const shareUrl = `${siteOrigin()}/s/${encodeURIComponent(item.ticker)}`;
  const hasBadges = item.isTrending || Boolean(item.listedAt);
  return (
    <View style={styles.cardWrap}>
      {/* Share button sits in its own absolute slot so its tap zone
          doesn't overlap the card's primary route. */}
      <View style={styles.shareSlot} pointerEvents="box-none">
        <ShareButton
          message={{
            context: 'stock',
            data: {
              ticker: item.ticker,
              change24hBps: item.change24hBps,
              url: shareUrl,
              // Passing displayName + price lights up the TikTok
              // preview modal — without these, the share button
              // falls back to the bounce-to-web flow on TikTok.
              displayName: item.displayName,
              priceCentiCents: item.currentPriceCentiCents,
            },
          }}
        />
      </View>
      <Pressable
        onPress={() => {
          haptics.light();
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
                  e.stopPropagation();
                  router.push(`/u/${encodeURIComponent(item.creatorUsername)}`);
                }}
                suppressHighlighting
                numberOfLines={1}
              >
                @{item.creatorUsername}
              </Text>
              {hasBadges ? (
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
            <Text style={styles.stat}>{item.holders.toLocaleString('en-US')}</Text>
          </View>
        </View>

        {/* Spacer keeps the footer pinned to the bottom — without
            this every card has a different overall height because
            the body content is different lengths. */}
        <View style={styles.spacer} />

        <View style={styles.footer}>
          <LikeButton stockId={item.stockId} liked={item.viewerLiked} count={item.likeCount} />
          <View style={styles.footerRight}>
            <Eye size={12} color={colors.textSecondary} strokeWidth={2.25} />
            <Text style={styles.footerText}>{item.viewerCount.toLocaleString('en-US')}</Text>
          </View>
        </View>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  cardWrap: { position: 'relative' },
  shareSlot: { position: 'absolute', top: 12, right: 12, zIndex: 10 },

  card: {
    backgroundColor: colors.surface,
    // 20px corner radius reads more "finance app" than the previous
    // 16px — pairs with the bigger price typography below to give
    // the card a premium feel instead of a generic web card port.
    borderRadius: 20,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 20,
    minHeight: 288,
    // Soft outer shadow on iOS + elevation on Android lifts the card
    // off the dark background so a feed of them reads as a stack of
    // physical tiles rather than flat outlines.
    shadowColor: '#000',
    shadowOpacity: 0.25,
    shadowOffset: { width: 0, height: 4 },
    shadowRadius: 12,
    elevation: 3,
  },
  cardPressed: {
    borderColor: withAlpha(colors.primary, 0.6),
    backgroundColor: colors.surfaceElev,
  },

  headerRow: { flexDirection: 'row', gap: 12, alignItems: 'flex-start', paddingRight: 36 },
  // Title col reserves vertical breathing room between display name
  // and meta row so a 2-line stock name doesn't crash into the
  // ticker/creator line. Matches web's `mt-1`.
  titleCol: { flex: 1, minWidth: 0 },
  name: {
    color: colors.textPrimary,
    // Mirrors web `text-2xl font-bold leading-tight` exactly:
    // 24 px / weight 700 / 28 px line height.
    fontSize: 24,
    fontWeight: '700',
    lineHeight: 28,
  },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginTop: 6,
    minHeight: 22,
  },
  meta: { color: colors.textSecondary, fontSize: 12, fontFamily: 'Menlo' },
  metaDim: { color: colors.textSecondary, fontFamily: 'Menlo', fontSize: 12 },
  metaLink: {
    color: colors.textSecondary,
    fontWeight: '600',
    fontSize: 12,
    flexShrink: 1,
  },

  // `marginLeft: 'auto'` mirrors web's `ml-auto`: badges push to the
  // right edge of the meta row, sitting inline with the ticker
  // instead of wrapping to a new line below it.
  badgeRow: { flexDirection: 'row', gap: 4, marginLeft: 'auto', flexShrink: 0 },
  badge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 6,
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
    marginTop: 20,
    marginBottom: 4,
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
    // 28 px / weight 800 — significantly bigger than web (text-xl =
    // 20 px) because portrait mobile real estate lets the price
    // breathe more than a 2-column web grid. Negative letter-spacing
    // gives a trading-terminal density.
    fontSize: 28,
    color: colors.primary,
    fontWeight: '800',
    marginTop: 4,
    letterSpacing: -0.5,
  },

  statsRow: { flexDirection: 'row', gap: spacing.lg, marginTop: spacing.sm },
  statCell: { flex: 1 },
  stat: {
    fontFamily: 'Menlo',
    fontSize: 13,
    color: colors.textPrimary,
    marginTop: 2,
  },

  spacer: { flex: 1, minHeight: 12 },

  footer: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: withAlpha(colors.border, 0.5),
  },
  footerRight: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  footerText: { fontFamily: 'Menlo', fontSize: 11, color: colors.textSecondary },
});
