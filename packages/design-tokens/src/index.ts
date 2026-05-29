export { colors, type ColorToken } from './colors';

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

export type SpacingToken = keyof typeof spacing;
export type RadiusToken = keyof typeof radius;

export {
  generateStockImageDataUri,
  generateStockImageSvg,
  __TEST_HASH,
  __TEST_PALETTES,
  type StockImageOptions,
} from './stock-image';
