/**
 * Stock-name font cosmetic. The Stock model still has a `customGlyphId`
 * column (legacy name from when the field stored unicode glyphs); it
 * now holds a font token from VIP_STOCK_FONTS — one of `display`,
 * `body`, `mono`. The glyph render path is gone: the font instead
 * drives the typography of the stock's display name everywhere it
 * appears (cards, detail page).
 *
 * Renaming the column would be a Prisma migration we don't need today;
 * the field name stays `customGlyphId` and this helper is the single
 * point that interprets the value as a font.
 */

import { isVipStockFontId } from '@stockwars/config';

const FONT_CLASSES: Record<string, string> = {
  display: 'font-display',
  body: 'font-body',
  mono: 'font-mono',
  serif: 'font-serif',
  script: 'font-script italic',
  fantasy: 'font-fantasy',
  condensed: 'font-condensed tracking-tight',
};

/**
 * Return a Tailwind font class for the given font token, or the
 * default `font-display` when the token is missing or invalid (e.g. a
 * stale row that still holds an old glyph name like "crown"). The
 * caller composes it with whatever `text-*` size + weight class their
 * surface expects.
 */
export function stockNameFontClass(fontId: string | null | undefined): string {
  if (!fontId || !isVipStockFontId(fontId)) return 'font-display';
  return FONT_CLASSES[fontId] ?? 'font-display';
}
