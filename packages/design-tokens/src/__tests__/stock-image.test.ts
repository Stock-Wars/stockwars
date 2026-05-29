import { describe, expect, it } from 'vitest';
import { colors } from '../colors';
import {
  __TEST_HASH,
  __TEST_PALETTES,
  generateStockImageDataUri,
  generateStockImageSvg,
} from '../stock-image';

describe('generateStockImageSvg', () => {
  it('is deterministic — same ticker always produces identical output', () => {
    const a = generateStockImageSvg('LEBRON23');
    const b = generateStockImageSvg('LEBRON23');
    const c = generateStockImageSvg('LEBRON23');
    expect(a).toBe(b);
    expect(b).toBe(c);
  });

  it('produces different SVGs for different tickers', () => {
    const a = generateStockImageSvg('LEBRON23');
    const b = generateStockImageSvg('SKIBIDI');
    expect(a).not.toBe(b);
  });

  it('is case-insensitive — same letters in any case give same SVG', () => {
    const upper = generateStockImageSvg('LEBRON23');
    const lower = generateStockImageSvg('lebron23');
    const mixed = generateStockImageSvg('LeBrOn23');
    expect(upper).toBe(lower);
    expect(lower).toBe(mixed);
  });

  it('renders a doubled letter pair for single-character tickers', () => {
    const svg = generateStockImageSvg('X');
    expect(svg).toContain('>XX<');
  });

  it('falls back to ?? for empty / all-symbol tickers', () => {
    const empty = generateStockImageSvg('');
    const symbols = generateStockImageSvg('!!!');
    expect(empty).toContain('>??<');
    expect(symbols).toContain('>??<');
  });

  it('contains the expected primary color for a known palette assignment', () => {
    // LEBRON23's hash is deterministic; pick the palette that the
    // hash actually maps to and assert the primary appears in the
    // output. Using __TEST_HASH + __TEST_PALETTES rather than
    // hardcoding the index keeps the test stable if palette order
    // ever shifts (the assertion is "we render the right pair",
    // not "the lime palette wins for LEBRON23 specifically").
    const hash = __TEST_HASH('LEBRON23');
    const palette = __TEST_PALETTES[hash % __TEST_PALETTES.length];
    expect(palette).toBeDefined();
    // biome-ignore lint/style/noNonNullAssertion: asserted defined on the line above
    const [primary, shadow] = palette!;
    const svg = generateStockImageSvg('LEBRON23');
    expect(svg).toContain(`fill="${primary}"`);
    expect(svg).toContain(`fill="${shadow}"`);
  });

  it('produces parseable SVG with a complete <svg>...</svg> envelope', () => {
    const svg = generateStockImageSvg('LEBRON23');
    expect(svg.startsWith('<svg')).toBe(true);
    expect(svg.endsWith('</svg>')).toBe(true);
    expect(svg).toContain('viewBox="0 0 100 100"');
    expect(svg).toContain('xmlns="http://www.w3.org/2000/svg"');
    // Letter glyph fill is the brand midnight color, not pure black,
    // so the tile feels on-brand against any of the six primaries.
    expect(svg).toContain(`fill="${colors.background}"`);
  });

  it('hash distributes roughly evenly across the six palettes', () => {
    // 1000 sequential synthetic tickers — picks each palette
    // somewhere between ~133 and ~233 times (expected 166.67 each;
    // ±20% per the spec). FNV-1a is well-distributed for short
    // ASCII inputs so this is a sanity check, not a tight bound.
    const counts = new Array<number>(__TEST_PALETTES.length).fill(0);
    for (let i = 0; i < 1000; i++) {
      const ticker = `T${i.toString(36).toUpperCase()}`;
      const hash = __TEST_HASH(ticker.toUpperCase());
      const idx = hash % __TEST_PALETTES.length;
      counts[idx] = (counts[idx] ?? 0) + 1;
    }
    const expected = 1000 / __TEST_PALETTES.length;
    for (const count of counts) {
      expect(count).toBeGreaterThanOrEqual(expected * 0.8);
      expect(count).toBeLessThanOrEqual(expected * 1.2);
    }
  });

  it('rounded=false drops the corner radius', () => {
    const rounded = generateStockImageSvg('LEBRON23');
    const square = generateStockImageSvg('LEBRON23', { rounded: false });
    expect(rounded).toContain('rx="12"');
    expect(square).toContain('rx="0"');
  });

  it('size override flows through to width/height attributes', () => {
    const svg = generateStockImageSvg('LEBRON23', { size: 360 });
    expect(svg).toContain('width="360"');
    expect(svg).toContain('height="360"');
    // viewBox stays canonical so the geometry doesn't drift.
    expect(svg).toContain('viewBox="0 0 100 100"');
  });
});

describe('generateStockImageDataUri', () => {
  it('returns a base64-encoded SVG data URI', () => {
    const uri = generateStockImageDataUri('LEBRON23');
    expect(uri.startsWith('data:image/svg+xml;base64,')).toBe(true);
    const base64 = uri.slice('data:image/svg+xml;base64,'.length);
    expect(base64.length).toBeGreaterThan(0);
    // Round-trip: decoding the base64 should produce the same SVG
    // that generateStockImageSvg emits, so consumers can be sure
    // they're rendering the exact same bytes either way.
    const decoded =
      typeof Buffer !== 'undefined' ? Buffer.from(base64, 'base64').toString('utf8') : atob(base64);
    expect(decoded).toBe(generateStockImageSvg('LEBRON23'));
  });
});
