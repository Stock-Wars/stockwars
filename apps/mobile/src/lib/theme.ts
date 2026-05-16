import { colors, radius, spacing, typography } from '@stockwars/design-tokens';

export { colors, radius, spacing, typography };

// Platform-specific font family names. React Native does not load
// Google fonts by default; until we wire `expo-font` (later phase) the
// app falls back to the platform sans for body + JetBrains Mono is
// approximated by the iOS/Android monospace face. The token strings
// from `@stockwars/design-tokens` are still the source of truth for
// design intent — this map keeps brand-voice unchanged when the
// fonts get bundled.
export const fontFamily = {
  display: undefined as string | undefined,
  body: undefined as string | undefined,
  mono: 'Menlo',
} as const;

export const fontSize = {
  xs: 12,
  sm: 14,
  base: 16,
  lg: 18,
  xl: 22,
  '2xl': 28,
  '3xl': 36,
  display: 44,
} as const;
