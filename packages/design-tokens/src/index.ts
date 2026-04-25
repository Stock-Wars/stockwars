export const colors = {
  primary: '#C4FF00', // electric lime
  background: '#0A0E1A', // midnight
  surface: '#131829', // cards, panels
  surfaceElev: '#1C2238', // modals, dropdowns
  border: '#252B42',
  textPrimary: '#F2F4FF',
  textSecondary: '#8B92B0',
  success: '#34D399', // up
  danger: '#F87171', // down
  goldAccent: '#FBBF24', // top stocks, achievements
} as const;

export const typography = {
  display: 'Space Grotesk',
  body: 'Inter',
  mono: 'JetBrains Mono',
} as const;

export const spacing = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 24,
  '2xl': 32,
  '3xl': 48,
} as const;

export const radius = {
  sm: 8,
  md: 12,
  lg: 16,
  xl: 20,
  full: 9999,
} as const;

export type ColorToken = keyof typeof colors;
export type SpacingToken = keyof typeof spacing;
export type RadiusToken = keyof typeof radius;
