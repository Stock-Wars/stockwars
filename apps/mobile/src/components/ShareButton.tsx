import { Share2 } from 'lucide-react-native';
import { Pressable, Share, StyleSheet, type ViewStyle } from 'react-native';
import { withAlpha } from '../lib/colors';
import {
  type LeaderboardShareInput,
  type ProfileShareInput,
  type StockShareInput,
  type TradeWinShareInput,
  leaderboardShareMessage,
  profileShareMessage,
  stockShareMessage,
  tradeWinShareMessage,
} from '../lib/share-messages';
import { colors, radius } from '../lib/theme';

export type ShareMessageInput =
  | { context: 'stock'; data: StockShareInput }
  | { context: 'profile'; data: ProfileShareInput }
  | { context: 'leaderboard'; data: LeaderboardShareInput }
  | { context: 'trade_win'; data: TradeWinShareInput };

type Props = {
  message: ShareMessageInput;
  /** `chip` — small bordered circle with just the icon (corner of a
   *  card). `pill` — wider rounded button with icon + label
   *  (inline beside other actions). Defaults to `chip`. */
  variant?: 'chip' | 'pill';
  size?: 'sm' | 'md';
  style?: ViewStyle;
};

/**
 * Native share button. Opens iOS's UIActivityViewController (or the
 * Android equivalent) via RN's `Share.share` with both a `message`
 * body and a `url` — iOS Messages, Mail, WhatsApp, and Twitter all
 * follow the `url` to fetch the Open Graph card the backend serves
 * at `/s/<ticker>/opengraph-image`, `/u/<user>/opengraph-image`,
 * `/leaderboards/opengraph-image`. The body provides the
 * fallback caption for any client that doesn't render OG cards.
 *
 * The OG cards themselves are unchanged web territory — this just
 * makes sure the mobile flow points at the same URLs the web flow
 * uses, so every share looks identical no matter which platform it
 * was triggered from.
 */
export function ShareButton({ message, variant = 'chip', size = 'sm', style }: Props) {
  async function onPress() {
    try {
      const body = buildMessage(message);
      const url = message.data.url;
      await Share.share({ message: body, url, title: 'Stock Wars' });
    } catch (err) {
      console.warn('[stockwars] share failed', err);
    }
  }
  const isPill = variant === 'pill';
  const iconSize = size === 'md' ? 18 : 14;
  return (
    <Pressable
      onPress={onPress}
      hitSlop={6}
      accessibilityLabel="Share"
      accessibilityRole="button"
      style={({ pressed }) => [
        isPill ? styles.pill : styles.chip,
        pressed ? styles.pressed : null,
        style,
      ]}
    >
      <Share2 color={colors.textPrimary} size={iconSize} strokeWidth={2.25} />
    </Pressable>
  );
}

function buildMessage(input: ShareMessageInput): string {
  switch (input.context) {
    case 'stock':
      return stockShareMessage(input.data);
    case 'profile':
      return profileShareMessage(input.data);
    case 'leaderboard':
      return leaderboardShareMessage(input.data);
    case 'trade_win':
      return tradeWinShareMessage(input.data);
  }
}

const styles = StyleSheet.create({
  chip: {
    width: 32,
    height: 32,
    borderRadius: radius.full,
    backgroundColor: colors.surfaceElev,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingHorizontal: 12,
    height: 36,
    borderRadius: radius.full,
    backgroundColor: colors.surfaceElev,
    borderWidth: 1,
    borderColor: colors.border,
  },
  pressed: { borderColor: withAlpha(colors.primary, 0.5) },
});
