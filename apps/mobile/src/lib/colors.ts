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

export function withAlpha(hex: string, alpha: number): string {
  const a = Math.max(0, Math.min(1, alpha));
  // Cached lookup for the brand palette stays fast for the common
  // case; for off-palette hex strings (e.g. the leaderboard's
  // gold/silver/bronze metallic literals) we parse on the fly
  // instead of returning the raw opaque hex — that was silently
  // breaking the silver/bronze podium tiles, which then rendered
  // as solid washed-out blocks instead of alpha-tinted surfaces.
  const cached = HEX_TO_RGB[hex];
  if (cached) {
    return `rgba(${cached[0]}, ${cached[1]}, ${cached[2]}, ${a})`;
  }
  const match = /^#?([0-9a-fA-F]{6})$/.exec(hex);
  if (!match) return hex;
  const stripped = match[1];
  const r = Number.parseInt(stripped.slice(0, 2), 16);
  const g = Number.parseInt(stripped.slice(2, 4), 16);
  const b = Number.parseInt(stripped.slice(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${a})`;
}
