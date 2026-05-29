/**
 * Brand color tokens. Defined in their own file so other modules in
 * this package (e.g. `stock-image.ts`) can import them without
 * cycling through `index.ts`'s own `export * from './stock-image'`.
 */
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
  // Extension palette for default stock images (geometric tile
  // generator). Two new hues, each with a 500/700 step so the
  // tile's diagonal half can shade darker. Listed alongside the
  // brand colors so they're documented, not magic numbers in
  // `stock-image.ts`.
  purple500: '#A855F7',
  purple700: '#7E22CE',
  blue500: '#60A5FA',
  blue700: '#2563EB',
  goldShadow: '#D89412', // 700-step shadow for goldAccent
  successShadow: '#10B981', // 700-step shadow for success (green pair)
  dangerShadow: '#DC2626', // 700-step shadow for danger (red pair)
  primaryShadow: '#9BCC00', // 700-step shadow for primary (lime pair)
} as const;

export type ColorToken = keyof typeof colors;
