import { ApiError, formatDollars } from '@stockwars/api-client';
import { STOCK_CREATION_COST_CENTS } from '@stockwars/config';
import { useRouter } from 'expo-router';
import { Users } from 'lucide-react-native';
import { useMemo, useState } from 'react';
import {
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { ContactPickerSheet } from '../../src/components/ContactPickerSheet';
import { Header } from '../../src/components/Header';
import { StockImage } from '../../src/components/StockImage';
import { StockWarsDots } from '../../src/components/StockWarsDots';
import { useApi } from '../../src/lib/api';
import { withAlpha } from '../../src/lib/colors';
import { haptics } from '../../src/lib/haptics';
import { useSession } from '../../src/lib/session';
import { colors, radius, spacing } from '../../src/lib/theme';

const TICKER_REGEX = /^[A-Z0-9]{3,10}$/;
// $1,000 burn (creation cost) + $500 min buy-in = $1,500 floor
const MIN_BALANCE_CENTS = STOCK_CREATION_COST_CENTS + 50_000n;

/**
 * Create-a-stock screen. Mirrors web's stock-create-form data flow but
 * trimmed to the core fields — name, ticker, description. VIP
 * customization (palette, glyph, custom upload) is intentionally
 * deferred: those rely on a paid Vercel Blob upload path which is
 * web-only this phase. Non-VIP creators on web get the exact same
 * scaled-down form anyway, so launch parity holds.
 *
 * Live preview is a mini StockImage + name + ticker in the layout the
 * Markets feed shows. Confidence-builder for first-time creators.
 */
export default function CreateTab() {
  const api = useApi();
  const session = useSession();
  const router = useRouter();
  const [displayName, setDisplayName] = useState('');
  const [ticker, setTicker] = useState('');
  const [description, setDescription] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [contactPickerOpen, setContactPickerOpen] = useState(false);

  const tickerNormalized = ticker.toUpperCase().replace(/[^A-Z0-9]/g, '');
  const tickerOk = TICKER_REGEX.test(tickerNormalized);
  const nameOk = displayName.trim().length > 0 && displayName.length <= 50;
  const descOk = description.length <= 280;

  const balanceCents = session.state.kind === 'ready' ? BigInt(session.state.user.cashBalance) : 0n;
  const balanceOk = balanceCents >= MIN_BALANCE_CENTS;
  const ready = nameOk && tickerOk && descOk && balanceOk && !busy;

  const previewTicker = tickerNormalized || 'TICK';
  const previewName = displayName.trim() || 'Your stock name';

  async function submit() {
    if (!ready) return;
    setBusy(true);
    setError(null);
    try {
      const res = await api.createStock({
        ticker: tickerNormalized,
        displayName: displayName.trim(),
        description: description.trim() || undefined,
      });
      await session.reload();
      router.replace(`/s/${encodeURIComponent(res.stock.ticker)}`);
    } catch (err) {
      if (err instanceof ApiError) {
        const body = err.body as { error?: string; message?: string } | null;
        setError(
          body?.error === 'ticker_taken'
            ? `$${tickerNormalized} is already taken. Try another ticker.`
            : body?.error === 'cooldown_active'
              ? 'You can only create a stock every 10 minutes. Try again soon.'
              : (body?.message ?? `Could not create stock (${err.status}).`),
        );
      } else {
        setError('Could not create stock.');
      }
      setBusy(false);
    }
  }

  const fee = useMemo(() => formatDollars(STOCK_CREATION_COST_CENTS), []);
  const minBalance = useMemo(() => formatDollars(MIN_BALANCE_CENTS), []);

  return (
    <View style={styles.root}>
      <Header title="Create" />
      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        keyboardVerticalOffset={64}
      >
        <ScrollView contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">
          <Text style={styles.h1}>Create a stock</Text>

          {/* Live preview — sits ABOVE the form so the user sees what
              they're building as they type. Matches the layout the
              Markets feed shows. */}
          <View style={styles.previewWrap}>
            <Text style={styles.dim}>Preview</Text>
            <View style={styles.previewCard}>
              <StockImage ticker={previewTicker} size={56} />
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={styles.previewName} numberOfLines={2}>
                  {previewName}
                </Text>
                <Text style={styles.previewMeta} numberOfLines={1}>
                  ${previewTicker}
                </Text>
              </View>
            </View>
          </View>

          <Field label="Stock name" hint={`${displayName.length}/50 · the meme`}>
            <TextInput
              value={displayName}
              onChangeText={(v) => setDisplayName(v.slice(0, 50))}
              placeholder="e.g. Trucker Diet"
              placeholderTextColor={colors.textSecondary}
              style={styles.input}
              autoCapitalize="words"
              autoCorrect={false}
            />
            {/* One-tap "use a name from my address book" shortcut.
                The button doesn't pre-load anything until the sheet
                opens — contacts permission isn't requested until
                the user actually taps. */}
            <Pressable
              onPress={() => {
                haptics.light();
                setContactPickerOpen(true);
              }}
              style={({ pressed }) => [
                styles.contactBtn,
                pressed ? styles.contactBtnPressed : null,
              ]}
              accessibilityRole="button"
              accessibilityLabel="Pick a name from your contacts"
            >
              <Users color={colors.primary} size={14} strokeWidth={2.25} />
              <Text style={styles.contactBtnText}>Suggest from contacts</Text>
            </Pressable>
          </Field>

          <Field
            label="Ticker"
            hint="3–10 uppercase letters or numbers"
            error={ticker && !tickerOk ? 'Use 3–10 letters / numbers only.' : null}
          >
            <TextInput
              value={ticker}
              onChangeText={(v) => setTicker(v.toUpperCase().slice(0, 10))}
              placeholder="TRDI"
              placeholderTextColor={colors.textSecondary}
              style={[styles.input, styles.inputMono]}
              autoCapitalize="characters"
              autoCorrect={false}
            />
          </Field>

          <Field label="Description (optional)" hint={`${description.length}/280`}>
            <TextInput
              value={description}
              onChangeText={(v) => setDescription(v.slice(0, 280))}
              placeholder="Why this stock?"
              placeholderTextColor={colors.textSecondary}
              style={[styles.input, styles.inputMulti]}
              multiline
              numberOfLines={3}
            />
          </Field>

          <View style={styles.feeBlock}>
            <Text style={styles.dim}>Cost</Text>
            <Text style={styles.feeText}>
              <Text style={styles.feeBig}>{fee}</Text>
              <Text style={styles.feeMuted}> burned to launch + $500 min buy-in</Text>
            </Text>
            {!balanceOk ? (
              <Text style={styles.warning}>
                You need at least {minBalance} to create a stock. Current balance:{' '}
                {formatDollars(balanceCents.toString())}.
              </Text>
            ) : null}
          </View>

          <Pressable
            onPress={submit}
            disabled={!ready}
            style={({ pressed }) => [
              styles.cta,
              !ready ? styles.ctaDisabled : null,
              pressed && ready ? styles.ctaPressed : null,
            ]}
          >
            {busy ? (
              <StockWarsDots size="md" />
            ) : (
              <Text style={styles.ctaText}>Create stock — {fee}</Text>
            )}
          </Pressable>

          {error ? <Text style={styles.error}>{error}</Text> : null}

          <Text style={styles.legal}>
            Stock Wars uses play money. Creating a stock burns {fee} from your balance and locks{' '}
            $500 into your starter position.
          </Text>
        </ScrollView>
      </KeyboardAvoidingView>
      <ContactPickerSheet
        visible={contactPickerOpen}
        onClose={() => setContactPickerOpen(false)}
        onPick={(name) => setDisplayName(name.slice(0, 50))}
      />
    </View>
  );
}

function Field({
  label,
  hint,
  error,
  children,
}: {
  label: string;
  hint?: string;
  error?: string | null;
  children: React.ReactNode;
}) {
  return (
    <View style={styles.field}>
      <View style={styles.fieldLabelRow}>
        <Text style={styles.fieldLabel}>{label}</Text>
        {hint ? <Text style={styles.fieldHint}>{hint}</Text> : null}
      </View>
      {children}
      {error ? <Text style={styles.error}>{error}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.background },
  scroll: { padding: spacing.lg, gap: spacing.lg, paddingBottom: spacing['3xl'] },

  h1: {
    color: colors.textPrimary,
    fontSize: 34,
    fontWeight: '800',
    letterSpacing: -0.5,
    marginBottom: spacing.xs,
  },
  dim: {
    fontFamily: 'Menlo',
    fontSize: 10,
    letterSpacing: 0.6,
    textTransform: 'uppercase',
    color: colors.textSecondary,
  },

  previewWrap: { gap: spacing.xs },
  previewCard: {
    flexDirection: 'row',
    gap: spacing.md,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.lg,
    padding: spacing.lg,
    alignItems: 'center',
  },
  previewName: { color: colors.textPrimary, fontSize: 18, fontWeight: '700' },
  previewMeta: { fontFamily: 'Menlo', fontSize: 12, color: colors.textSecondary, marginTop: 2 },

  field: { gap: 6 },
  fieldLabelRow: { flexDirection: 'row', justifyContent: 'space-between' },
  fieldLabel: {
    color: colors.textPrimary,
    fontSize: 13,
    fontWeight: '700',
    letterSpacing: 0.3,
  },
  fieldHint: { fontFamily: 'Menlo', fontSize: 11, color: colors.textSecondary },
  input: {
    backgroundColor: colors.surfaceElev,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    paddingHorizontal: spacing.md,
    minHeight: 48,
    color: colors.textPrimary,
    fontSize: 16,
  },
  inputMono: { fontFamily: 'Menlo', textTransform: 'uppercase' },
  inputMulti: { minHeight: 80, paddingTop: spacing.sm, textAlignVertical: 'top' },

  // Lime-tinted pill under the stock-name field that opens the
  // contact picker sheet. Small affordance — primary action is
  // still typing a name; this is the shortcut for "make a stock
  // of a friend".
  contactBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: 6,
    marginTop: spacing.xs,
    paddingHorizontal: spacing.md,
    paddingVertical: 6,
    borderRadius: radius.full,
    backgroundColor: withAlpha(colors.primary, 0.1),
    borderWidth: 1,
    borderColor: withAlpha(colors.primary, 0.4),
  },
  contactBtnPressed: { backgroundColor: withAlpha(colors.primary, 0.18) },
  contactBtnText: {
    fontFamily: 'Menlo',
    fontSize: 11,
    color: colors.primary,
    fontWeight: '700',
    letterSpacing: 0.4,
    textTransform: 'uppercase',
  },

  feeBlock: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    padding: spacing.md,
    gap: 4,
  },
  feeText: { color: colors.textPrimary, fontSize: 14, fontFamily: 'Menlo' },
  feeBig: { color: colors.primary, fontWeight: '800', fontSize: 16 },
  feeMuted: { color: colors.textSecondary },
  warning: {
    marginTop: 6,
    color: colors.danger,
    fontSize: 13,
  },

  cta: {
    minHeight: 52,
    borderRadius: radius.md,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  ctaDisabled: { opacity: 0.45 },
  ctaPressed: { transform: [{ scale: 0.985 }], backgroundColor: withAlpha(colors.primary, 0.9) },
  ctaText: { color: colors.background, fontSize: 16, fontWeight: '800', letterSpacing: 0.3 },

  error: { color: colors.danger, fontSize: 13 },
  legal: {
    color: colors.textSecondary,
    fontSize: 12,
    lineHeight: 18,
    textAlign: 'center',
    marginTop: spacing.md,
  },
});
