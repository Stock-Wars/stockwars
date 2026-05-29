import { type ClassValue, clsx } from 'clsx';
import { twMerge } from 'tailwind-merge';

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

/**
 * Pick black or white text for a given background hex so the
 * foreground stays readable. Uses sRGB luminance with the standard
 * 0.179 threshold — same heuristic Material / Tailwind use under
 * the hood. We snap to the brand's midnight + textPrimary tokens
 * so the colors stay on-palette instead of shipping pure #000/#fff.
 *
 * Used by the avatar circle (VIP perk: avatar inherits the user's
 * chosen `vipUsernameColor`). Falls through to midnight on any
 * malformed input — the worst case is a slightly-low-contrast
 * letter, never a crash.
 */
export function readableTextColor(hex: string): string {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex);
  if (!m) return '#0A0E1A'; // brand-midnight
  const n = Number.parseInt(m[1] ?? '', 16);
  if (Number.isNaN(n)) return '#0A0E1A';
  const r = ((n >> 16) & 0xff) / 255;
  const g = ((n >> 8) & 0xff) / 255;
  const b = (n & 0xff) / 255;
  // Gamma-correct each channel before weighting — the simpler
  // average-of-RGB heuristic over-prefers white text on saturated
  // colors that read fine in either mode.
  const lin = (c: number) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  const L = 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
  return L > 0.179 ? '#0A0E1A' : '#F2F4FF'; // midnight or textPrimary
}
