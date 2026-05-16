import type { ReactNode } from 'react';
import { StyleSheet, View, type ViewStyle } from 'react-native';
import { type Edge, SafeAreaView } from 'react-native-safe-area-context';
import { colors, spacing } from '../lib/theme';

type Props = {
  children: ReactNode;
  /** Padding applied around the inner content. Pass `null` for none
   *  (e.g. when a screen needs edge-to-edge content like a list). */
  padding?: keyof typeof spacing | null;
  /** Safe-area edges to inset against. Defaults to top + bottom; pass
   *  `[]` to opt out (useful when a Tab/Stack already insets). */
  edges?: Edge[];
  style?: ViewStyle;
};

export function Screen({ children, padding = 'xl', edges = ['top'], style }: Props) {
  const padValue = padding ? spacing[padding] : 0;
  return (
    <SafeAreaView style={styles.root} edges={edges}>
      <View style={[styles.body, { padding: padValue }, style]}>{children}</View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.background },
  body: { flex: 1 },
});
