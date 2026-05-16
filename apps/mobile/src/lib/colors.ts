import { colors } from '@stockwars/design-tokens';

/**
 * RGBA helper — the web uses Tailwind's `/20` alpha sugar
 * (`bg-brand-lime/20`); React Native's StyleSheet only takes literal
 * color strings, so we synthesize `rgba()` from a hex + alpha 0..1
 * here. Limited to the brand palette so a bare alpha against an
 * off-brand hex isn't possible.
 */
const HEX_TO_RGB: Record<string, [number, number, number]> = (() => {
  const out: Record<string, [number, number, number]> = {};
  for (const [_key, hex] of Object.entries(colors)) {
    const stripped = hex.replace('#', '');
    const r = Number.parseInt(stripped.slice(0, 2), 16);
    const g = Number.parseInt(stripped.slice(2, 4), 16);
    const b = Number.parseInt(stripped.slice(4, 6), 16);
    out[hex] = [r, g, b];
  }
  return out;
})();

export function withAlpha(brandHex: string, alpha: number): string {
  const rgb = HEX_TO_RGB[brandHex];
  if (!rgb) return brandHex; // graceful degradation for off-palette inputs
  const a = Math.max(0, Math.min(1, alpha));
  return `rgba(${rgb[0]}, ${rgb[1]}, ${rgb[2]}, ${a})`;
}
