import { ApiError, formatDollars } from '@stockwars/api-client';
import { Flame } from 'lucide-react-native';
import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useApi } from '../lib/api';
import { withAlpha } from '../lib/colors';
import { colors, radius, spacing } from '../lib/theme';
import { StockWarsDots } from './StockWarsDots';

const DAY_MS = 24 * 60 * 60 * 1000;

type Props = {
  /** Initial streak length (the user's `streakDays`). */
  initialStreakDays: number;
  /** Initial `lastDailyClaimAt` ISO timestamp; null when never claimed. */
  initialLastClaimAt: string | null;
  /** Fired after a successful claim so the portfolio can re-pull the
   *  parent state (net worth + cash balance both move). */
  onClaimed?: () => void;
};

/**
 * Daily streak card — mobile port of web's StreakCard. Shows the
 * current streak as 7 filled-or-empty pips and a CTA that either
 * claims today's bonus or counts down to the next claim window.
 *
 * Sits under the net-worth tile on the Portfolio tab so the user
 * sees their free daily right where they check their balance.
 */
export function DailyRewardCard({ initialStreakDays, initialLastClaimAt, onClaimed }: Props) {
  const api = useApi();
  const [streak, setStreak] = useState(initialStreakDays);
  const [nextClaimAt, setNextClaimAt] = useState<Date | null>(
    initialLastClaimAt ? new Date(new Date(initialLastClaimAt).getTime() + DAY_MS) : null,
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lastClaimAmount, setLastClaimAmount] = useState<string | null>(null);

  const cooldownActive = nextClaimAt ? nextClaimAt.getTime() > Date.now() : false;

  async function claim() {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const result = await api.claimStreak();
      setStreak(result.streakDays);
      setNextClaimAt(new Date(result.nextClaimAt));
      setLastClaimAmount(result.amountCents);
      onClaimed?.();
    } catch (err) {
      if (err instanceof ApiError && err.status === 409) {
        setError('Already claimed today — come back tomorrow.');
      } else {
        console.warn('[stockwars] daily claim failed', err);
        setError('Could not claim. Try again.');
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <View style={styles.card}>
      <View style={styles.header}>
        <View style={styles.iconWrap}>
          <Flame color={colors.primary} size={16} strokeWidth={2.5} />
        </View>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={styles.title}>Daily streak</Text>
          <Text style={styles.subtitle}>
            Day {streak} ·{' '}
            {lastClaimAmount
              ? `+${formatDollars(lastClaimAmount)} just landed`
              : 'Bigger streak = bigger reward'}
          </Text>
        </View>
      </View>

      <View style={styles.pips}>
        {Array.from({ length: 7 }).map((_, i) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: fixed-length range list
          <View key={i} style={[styles.pip, i < Math.min(streak, 7) ? styles.pipFilled : null]} />
        ))}
      </View>

      <Pressable
        onPress={() => void claim()}
        disabled={busy || cooldownActive}
        style={({ pressed }) => [
          styles.btn,
          cooldownActive ? styles.btnSecondary : null,
          pressed && !busy && !cooldownActive ? styles.btnPressed : null,
          busy ? styles.btnBusy : null,
        ]}
        accessibilityRole="button"
      >
        {busy ? (
          <StockWarsDots size="md" tone="onLime" />
        ) : (
          <Text style={[styles.btnText, cooldownActive ? styles.btnTextSecondary : null]}>
            {cooldownActive ? 'Come back tomorrow' : "Claim today's bonus"}
          </Text>
        )}
      </Pressable>

      {error ? <Text style={styles.error}>{error}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.lg,
    gap: spacing.md,
  },
  header: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  iconWrap: {
    width: 32,
    height: 32,
    borderRadius: radius.full,
    backgroundColor: withAlpha(colors.primary, 0.14),
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: { color: colors.textPrimary, fontWeight: '800', fontSize: 15 },
  subtitle: { color: colors.textSecondary, fontSize: 12, marginTop: 2 },

  pips: { flexDirection: 'row', gap: 6 },
  pip: {
    flex: 1,
    height: 6,
    borderRadius: 3,
    backgroundColor: colors.surfaceElev,
  },
  pipFilled: { backgroundColor: colors.primary },

  btn: {
    minHeight: 44,
    backgroundColor: colors.primary,
    borderRadius: radius.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  btnSecondary: {
    backgroundColor: colors.surfaceElev,
    borderWidth: 1,
    borderColor: colors.border,
  },
  btnPressed: { opacity: 0.88 },
  btnBusy: { opacity: 0.7 },
  btnText: { color: colors.background, fontWeight: '800', fontSize: 14 },
  btnTextSecondary: { color: colors.textSecondary, fontSize: 13, fontWeight: '700' },

  error: { color: colors.danger, fontSize: 12 },
});
