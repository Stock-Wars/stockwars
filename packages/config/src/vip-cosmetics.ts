// Phase 7: curated VIP cosmetic palettes. Every value writeable to
// User.vip* / Stock.custom* MUST be checked against one of these
// readonly tuples server-side — that's how we keep "VIP customization"
// from becoming "anyone can ship arbitrary hex/glyphs through the API".

/**
 * VIP username color palette. Curated to 14 entries — eight basic
 * solid hues, three metallics, and three animated sparkly gem
 * effects. Each entry is either a hex string the renderer paints
 * as a chrome-treated solid color, or an `fx:*` sentinel that the
 * renderer maps to an animated keyframe cycle (sparkly gems).
 *
 * Order: basics → metallics → sparkly.
 */
export const VIP_USERNAME_COLORS = [
  // 8 basic solid colors
  '#C4FF00', // lime
  '#34D399', // green
  '#3B82F6', // blue
  '#A855F7', // purple
  '#EC4899', // pink
  '#F97316', // orange
  '#F87171', // red
  '#FFFFFF', // white
  // 3 metallics — single fixed metal color with a bright halo
  // text-shadow that reads as a "shine" along the letterform edges.
  // Not animated; the polish lives in the halo, not in a hue cycle.
  'fx:gold',
  'fx:silver',
  'fx:bronze',
  // 5 neon-glow tokens — single saturated hue with a strong colored
  // halo that pulses gently in intensity to feel like a glowing
  // sign. Animation is brightness-only so the hue identity is
  // immediately legible.
  'fx:glow-cyan',
  'fx:glow-magenta',
  'fx:glow-green',
  'fx:glow-violet',
  'fx:glow-orange',
] as const;
export type VipUsernameColor = (typeof VIP_USERNAME_COLORS)[number];

/**
 * Metallic tokens render as a single fixed color with a bright
 * halo text-shadow. `color` is the body of the letter, `glow` is
 * the halo that wraps the edges — pairing them gives the "polished
 * metal with a white edge highlight" look the picker promises.
 */
export const VIP_USERNAME_METALLIC: Record<string, { color: string; glow: string }> = {
  'fx:gold': { color: '#FFD700', glow: '#FFF6A8' },
  'fx:silver': { color: '#D4DAE8', glow: '#FFFFFF' },
  'fx:bronze': { color: '#CD7F32', glow: '#FFE0B5' },
};

/**
 * Neon glow tokens. The text body sits at full saturation; the
 * `halo` color renders as a wide, blurred text-shadow. The renderer
 * pulses brightness between `dim` and `bright` so the sign feels
 * alive. Single hue, animated intensity only — no hue cycling, so
 * the identity reads cleanly at any animation phase.
 */
export const VIP_USERNAME_GLOW: Record<
  string,
  { dim: string; bright: string; halo: string; durationMs: number }
> = {
  'fx:glow-cyan': {
    dim: '#0891B2',
    bright: '#67E8F9',
    halo: '#00E5FF',
    durationMs: 1700,
  },
  'fx:glow-magenta': {
    dim: '#BE185D',
    bright: '#FBA8D2',
    halo: '#FF1F8F',
    durationMs: 1700,
  },
  'fx:glow-green': {
    dim: '#15803D',
    bright: '#86EFAC',
    halo: '#22FF7A',
    durationMs: 1700,
  },
  'fx:glow-violet': {
    dim: '#6D28D9',
    bright: '#C4B5FD',
    halo: '#8B5CF6',
    durationMs: 1700,
  },
  'fx:glow-orange': {
    dim: '#C2410C',
    bright: '#FED7AA',
    halo: '#FF7A1A',
    durationMs: 1700,
  },
};

export const VIP_BADGES = [
  'early_supporter',
  'high_roller',
  'whale',
  'tycoon',
  'verified_creator',
  // Cosmetics granted by currency pack purchases — must mirror the
  // `cosmetic` ids in currency-packs.ts so grants always map to a
  // valid badge id.
  'starter_badge',
  'whale_badge',
  'ultra_whale_badge',
] as const;
export type VipBadgeId = (typeof VIP_BADGES)[number];

// Stock branding palettes — primary + accent paired so the curve
// pages render coherent gradients. VIP creators pick a pair, not
// individual hexes. Order is intentional: the first row is the
// neutral/monotone scale (the bias the user asked for — minimalist
// black/white/gray pairs that read clean alongside any UI), then
// the saturated brand colors, then softer accent pairs.
export const VIP_STOCK_PALETTES: ReadonlyArray<readonly [string, string]> = [
  // Monotone scale — pure white through black via gray steps.
  ['#FFFFFF', '#A1A1AA'], // pure white
  ['#E5E7EB', '#9CA3AF'], // silver
  ['#D4D4D8', '#71717A'], // pearl
  ['#A1A1AA', '#52525B'], // light gray
  ['#71717A', '#3F3F46'], // gray
  ['#52525B', '#27272A'], // graphite
  ['#27272A', '#000000'], // onyx
  ['#0A0A0A', '#1F1F1F'], // jet
  // Saturated brand colors.
  ['#C4FF00', '#9BCC00'], // lime
  ['#FBBF24', '#D89412'], // gold
  ['#34D399', '#10B981'], // green
  ['#F87171', '#DC2626'], // red
  ['#A855F7', '#7C3AED'], // purple
  ['#60A5FA', '#2563EB'], // blue
  ['#EC4899', '#BE185D'], // pink
  ['#F97316', '#EA580C'], // orange
  ['#14B8A6', '#0F766E'], // teal
  ['#8B5CF6', '#5B21B6'], // violet
  ['#06B6D4', '#0E7490'], // cyan
  ['#84CC16', '#3F6212'], // chartreuse
  ['#D946EF', '#86198F'], // fuchsia
  // Soft pastels — for creators who want a calmer card.
  ['#D1FAE5', '#10B981'], // mint
  ['#FEE2E2', '#EF4444'], // rose
  ['#DBEAFE', '#3B82F6'], // sky
  ['#FEF3C7', '#F59E0B'], // sunshine
  ['#FCE7F3', '#EC4899'], // blush
  ['#E0E7FF', '#6366F1'], // periwinkle
] as const;

// Flat allow-set built from VIP_STOCK_PALETTES so server-side write
// validation can check each (primary, accent) tuple in one lookup.
export const VIP_STOCK_PALETTE_KEYS: ReadonlySet<string> = new Set(
  VIP_STOCK_PALETTES.map(([primary, accent]) => `${primary}|${accent}`),
);

// Stock-name font cosmetic. Replaces the earlier glyph picker — the
// VIP customization now styles the stock's display name typography
// instead of stamping a unicode icon onto the tile. The DB column is
// still named `customGlyphId` (no migration); these tokens are what
// actually get written to it now. The web app maps each token to a
// Tailwind font class (see stock-name-font.ts on the web side).
//
// The first three (display / body / mono) bind to the brand fonts
// loaded via `next/font` in the root layout. The rest map to
// system-stack families (serif, cursive, fantasy, condensed) so we
// can broaden the cosmetic without dragging more web fonts into
// every page load — the tradeoff is the rendering depends on what
// the viewer's OS ships, which we surface in the picker UI.
export const VIP_STOCK_FONTS = [
  'display',
  'body',
  'mono',
  'serif',
  'script',
  'fantasy',
  'condensed',
] as const;
export type VipStockFontId = (typeof VIP_STOCK_FONTS)[number];

// Type guards — accept arbitrary input, narrow to the curated literal type.
export function isVipUsernameColor(value: unknown): value is VipUsernameColor {
  return typeof value === 'string' && (VIP_USERNAME_COLORS as readonly string[]).includes(value);
}

export function isVipBadgeId(value: unknown): value is VipBadgeId {
  return typeof value === 'string' && (VIP_BADGES as readonly string[]).includes(value);
}

export function isVipStockFontId(value: unknown): value is VipStockFontId {
  return typeof value === 'string' && (VIP_STOCK_FONTS as readonly string[]).includes(value);
}

export function isVipStockPalette(primary: string, accent: string): boolean {
  return VIP_STOCK_PALETTE_KEYS.has(`${primary}|${accent}`);
}

// VIP per-month stock-creation cap. Free tier remains MAX_STOCKS_PER_MONTH_FREE
// from constants.ts; this lives next to the other VIP knobs because the gating
// site is the same.
export const VIP_STOCK_DESCRIPTION_MAX_LENGTH = 200;
