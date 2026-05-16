import { StyleSheet, Text, View } from 'react-native';
import { Screen } from '../../src/components/Screen';
import { colors, spacing } from '../../src/lib/theme';

export default function CreateTab() {
  return (
    <Screen>
      <Text style={styles.header}>Create a stock</Text>
      <View style={styles.body}>
        <Text style={styles.title}>Coming soon.</Text>
        <Text style={styles.copy}>
          Trade stocks of anything — memes, friends, inside jokes. The creation flow lands in the
          next drop.
        </Text>
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  header: {
    color: colors.textPrimary,
    fontSize: 28,
    fontWeight: '700',
    marginBottom: spacing['2xl'],
  },
  body: { flex: 1, justifyContent: 'center', gap: spacing.md },
  title: { color: colors.textPrimary, fontSize: 22, fontWeight: '600' },
  copy: { color: colors.textSecondary, fontSize: 15, lineHeight: 22 },
});
