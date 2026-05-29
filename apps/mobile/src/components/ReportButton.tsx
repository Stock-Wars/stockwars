import { ApiError, type ReportReason, type ReportTargetType } from '@stockwars/api-client';
import { Flag, X } from 'lucide-react-native';
import { useState } from 'react';
import {
  Alert,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useApi } from '../lib/api';
import { withAlpha } from '../lib/colors';
import { colors, radius, spacing } from '../lib/theme';
import { StockWarsDots } from './StockWarsDots';

type Props = {
  targetType: ReportTargetType;
  targetId: string;
  /** Short human label shown in the confirmation copy ("Reporting
   *  $BTT — Bitcoin"). Helps the user double-check they're hitting
   *  the right target. */
  targetLabel: string;
  /** When true the trigger renders as a small pill alongside the
   *  share button; when false (default) it's a chip with just the
   *  flag glyph. */
  variant?: 'chip' | 'pill';
};

const REASONS: Array<{ value: ReportReason; label: string; copy: string }> = [
  { value: 'HATE_SPEECH', label: 'Hate speech', copy: 'Slurs, harassment of a group.' },
  {
    value: 'SEXUAL_CONTENT',
    label: 'Sexual content',
    copy: 'Nudity or sexually explicit material.',
  },
  {
    value: 'TARGETED_HARASSMENT',
    label: 'Targeted harassment',
    copy: 'Repeated attacks on a specific person.',
  },
  {
    value: 'REAL_PERSON_NONFAMOUS',
    label: 'Real person (non-famous)',
    copy: 'A stock of an actual non-public person.',
  },
  { value: 'SPAM', label: 'Spam', copy: 'Off-topic, copy-paste, advertising.' },
  { value: 'OTHER', label: 'Other', copy: 'Something else worth a look.' },
];

/**
 * Tap to flag a stock / comment / user. Mirrors apps/web's
 * `<ReportButton />` flow: a small flag glyph that opens a slide-up
 * sheet with six reason cards + an optional "anything else" note,
 * then POSTs to /api/reports.
 *
 * Hidden behind the share cluster so it doesn't compete with primary
 * actions, but always one tap away when something needs moderation.
 */
export function ReportButton({ targetType, targetId, targetLabel, variant = 'chip' }: Props) {
  const insets = useSafeAreaInsets();
  const api = useApi();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState<ReportReason | null>(null);
  const [detail, setDetail] = useState('');
  const [busy, setBusy] = useState(false);

  function reset() {
    setReason(null);
    setDetail('');
    setBusy(false);
  }

  async function submit() {
    if (!reason || busy) return;
    setBusy(true);
    try {
      await api.createReport({ targetType, targetId, reason, detail: detail.trim() || null });
      setOpen(false);
      reset();
      Alert.alert(
        'Report submitted',
        "Thanks. We'll take a look and act fast if it breaks the rules.",
      );
    } catch (err) {
      if (err instanceof ApiError && err.status === 429) {
        Alert.alert(
          "You've already reported this",
          "Hang tight — we're still reviewing your previous report.",
        );
        setOpen(false);
        reset();
      } else {
        Alert.alert('Could not submit', 'Try again in a moment.');
      }
      setBusy(false);
    }
  }

  const isPill = variant === 'pill';

  return (
    <>
      <Pressable
        onPress={() => setOpen(true)}
        hitSlop={6}
        accessibilityLabel="Report"
        accessibilityRole="button"
        style={({ pressed }) => [
          isPill ? styles.pillTrigger : styles.chipTrigger,
          pressed ? styles.triggerPressed : null,
        ]}
      >
        <Flag color={colors.textSecondary} size={isPill ? 16 : 14} strokeWidth={2.25} />
        {isPill ? <Text style={styles.pillLabel}>Report</Text> : null}
      </Pressable>

      <Modal
        visible={open}
        transparent
        animationType="slide"
        onRequestClose={() => {
          setOpen(false);
          reset();
        }}
        presentationStyle="overFullScreen"
      >
        <Pressable
          style={styles.backdrop}
          onPress={() => {
            setOpen(false);
            reset();
          }}
        >
          <Pressable
            onPress={(e) => e.stopPropagation()}
            style={[styles.sheet, { paddingBottom: insets.bottom + spacing.md }]}
          >
            <View style={styles.dragHandle} />
            <View style={styles.header}>
              <View style={{ flex: 1 }}>
                <Text style={styles.title}>Report</Text>
                <Text style={styles.subtitle} numberOfLines={1}>
                  {targetLabel}
                </Text>
              </View>
              <Pressable
                onPress={() => {
                  setOpen(false);
                  reset();
                }}
                hitSlop={10}
                style={styles.closeBtn}
              >
                <X color={colors.textPrimary} size={18} strokeWidth={2.25} />
              </Pressable>
            </View>

            <ScrollView contentContainerStyle={styles.reasonsList}>
              {REASONS.map((r) => {
                const active = reason === r.value;
                return (
                  <Pressable
                    key={r.value}
                    onPress={() => setReason(r.value)}
                    style={({ pressed }) => [
                      styles.reasonRow,
                      active ? styles.reasonRowActive : null,
                      pressed ? styles.reasonRowPressed : null,
                    ]}
                  >
                    <View style={[styles.dot, active ? styles.dotActive : null]} />
                    <View style={{ flex: 1 }}>
                      <Text style={[styles.reasonLabel, active ? styles.reasonLabelActive : null]}>
                        {r.label}
                      </Text>
                      <Text style={styles.reasonCopy}>{r.copy}</Text>
                    </View>
                  </Pressable>
                );
              })}
            </ScrollView>

            <Text style={styles.detailLabel}>Anything else? (optional)</Text>
            <TextInput
              value={detail}
              onChangeText={setDetail}
              placeholder="Add context for the moderator…"
              placeholderTextColor={colors.textSecondary}
              style={styles.detailInput}
              multiline
              maxLength={500}
            />

            <Pressable
              onPress={submit}
              disabled={!reason || busy}
              style={({ pressed }) => [
                styles.submitBtn,
                !reason || busy ? styles.submitBtnDisabled : null,
                pressed ? styles.submitBtnPressed : null,
              ]}
            >
              {busy ? (
                <StockWarsDots size="md" tone="onLime" />
              ) : (
                <Text style={styles.submitBtnText}>Submit report</Text>
              )}
            </Pressable>
          </Pressable>
        </Pressable>
      </Modal>
    </>
  );
}

const styles = StyleSheet.create({
  chipTrigger: {
    width: 32,
    height: 32,
    borderRadius: radius.full,
    backgroundColor: colors.surfaceElev,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pillTrigger: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: spacing.md,
    height: 36,
    borderRadius: radius.full,
    backgroundColor: colors.surfaceElev,
    borderWidth: 1,
    borderColor: colors.border,
  },
  pillLabel: { color: colors.textPrimary, fontWeight: '700', fontSize: 13 },
  triggerPressed: { borderColor: withAlpha(colors.danger, 0.5) },

  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.6)', justifyContent: 'flex-end' },
  sheet: {
    backgroundColor: colors.background,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    paddingTop: 8,
    paddingHorizontal: spacing.lg,
    gap: spacing.md,
    width: '100%',
    maxWidth: 560,
    alignSelf: 'center',
  },
  dragHandle: {
    width: 40,
    height: 4,
    borderRadius: 2,
    backgroundColor: colors.border,
    alignSelf: 'center',
    marginBottom: spacing.sm,
  },
  header: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  title: { color: colors.textPrimary, fontSize: 22, fontWeight: '800' },
  subtitle: { color: colors.textSecondary, fontSize: 13, marginTop: 4 },
  closeBtn: {
    width: 32,
    height: 32,
    borderRadius: radius.full,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },

  reasonsList: { gap: spacing.sm, paddingBottom: spacing.md },
  reasonRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.md,
    padding: spacing.md,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  reasonRowActive: {
    borderColor: colors.primary,
    backgroundColor: withAlpha(colors.primary, 0.08),
  },
  reasonRowPressed: { opacity: 0.92 },
  dot: {
    width: 18,
    height: 18,
    borderRadius: 9,
    borderWidth: 2,
    borderColor: colors.border,
    marginTop: 2,
  },
  dotActive: {
    borderColor: colors.primary,
    backgroundColor: colors.primary,
  },
  reasonLabel: { color: colors.textPrimary, fontSize: 14, fontWeight: '700' },
  reasonLabelActive: { color: colors.primary },
  reasonCopy: { color: colors.textSecondary, fontSize: 12, marginTop: 2, lineHeight: 16 },

  detailLabel: {
    fontFamily: 'Menlo',
    fontSize: 10,
    letterSpacing: 0.6,
    textTransform: 'uppercase',
    color: colors.textSecondary,
  },
  detailInput: {
    minHeight: 60,
    maxHeight: 120,
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    color: colors.textPrimary,
    fontSize: 14,
  },
  submitBtn: {
    minHeight: 48,
    backgroundColor: colors.primary,
    borderRadius: radius.md,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: spacing.xs,
  },
  submitBtnDisabled: { opacity: 0.4 },
  submitBtnPressed: { opacity: 0.9 },
  submitBtnText: { color: colors.background, fontWeight: '800', fontSize: 15 },
});
