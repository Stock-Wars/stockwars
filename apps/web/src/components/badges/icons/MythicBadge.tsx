import type { FC } from 'react';
import { useId } from 'react';
import type { BadgeIconProps } from './types';

/**
 * Phase 7 follow-on: Mythic prestige badge SVG.
 *
 * The crown of the ladder — visually distinct on two axes:
 *
 *   1. **Aura** — a radial glow circle (r=110) sitting BEHIND the
 *      drop shadow extends past the 200-unit viewBox. Other tiers
 *      have no aura. The parent `<svg>` ships `overflow="visible"`
 *      so the aura isn't clipped at the viewBox edge.
 *   2. **Multi-stop face gradient** — white → lime → purple →
 *      crimson, vs. the single-color metals of Bronze/Silver/Gold/
 *      Platinum.
 *
 * 12-point burst star glyph in white. Specular highlight at 0.4 —
 * a hair brighter than Gold, dimmer than Platinum, so the metal
 * tones don't compete with the aura's color halo.
 *
 * No motion in this component itself. The `<PrestigeBadge />`
 * wrapper applies the slow-rotate-on-Mythic Framer Motion treatment
 * — keeping motion out of the icon means the SVG stays trivially
 * server-renderable for the OG-card use case later.
 */
export const MythicBadge: FC<BadgeIconProps> = ({ size = 32, className, title = 'Mythic' }) => {
  const id = useId();
  const faceId = `my-face-${id}`;
  const innerId = `my-inner-${id}`;
  const auraId = `my-aura-${id}`;
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 200 200"
      overflow="visible"
      className={className}
      role="img"
      aria-label={title}
      focusable="false"
    >
      <title>{title}</title>
      <defs>
        <radialGradient id={faceId} cx="40%" cy="35%" r="70%">
          <stop offset="0%" stopColor="#FFFFFF" />
          <stop offset="25%" stopColor="#C4FF00" />
          <stop offset="60%" stopColor="#A855F7" />
          <stop offset="100%" stopColor="#831843" />
        </radialGradient>
        <radialGradient id={innerId} cx="50%" cy="55%" r="60%">
          <stop offset="0%" stopColor="#0A0E1A" stopOpacity="0" />
          <stop offset="100%" stopColor="#0A0E1A" stopOpacity="0.5" />
        </radialGradient>
        <radialGradient id={auraId} cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor="#C4FF00" stopOpacity="0.4" />
          <stop offset="50%" stopColor="#A855F7" stopOpacity="0.25" />
          <stop offset="100%" stopColor="#EC4899" stopOpacity="0" />
        </radialGradient>
      </defs>
      {/* Aura — rendered FIRST so it sits behind the drop shadow + body. */}
      <circle cx="100" cy="100" r="110" fill={`url(#${auraId})`} />
      <g transform="translate(2,4)" opacity="0.5">
        <path
          d="M 100 25 L 114 43 L 136 35 L 138 58 L 160 64 L 153 84 L 170 100 L 153 116 L 160 136 L 138 142 L 136 165 L 114 157 L 100 175 L 86 157 L 64 165 L 62 142 L 40 136 L 47 116 L 30 100 L 47 84 L 40 64 L 62 58 L 64 35 L 86 43 Z"
          fill="#000000"
        />
      </g>
      <path
        d="M 100 25 L 114 43 L 136 35 L 138 58 L 160 64 L 153 84 L 170 100 L 153 116 L 160 136 L 138 142 L 136 165 L 114 157 L 100 175 L 86 157 L 64 165 L 62 142 L 40 136 L 47 116 L 30 100 L 47 84 L 40 64 L 62 58 L 64 35 L 86 43 Z"
        fill={`url(#${faceId})`}
      />
      <path
        d="M 100 25 L 114 43 L 136 35 L 138 58 L 160 64 L 153 84 L 170 100 L 153 116 L 160 136 L 138 142 L 136 165 L 114 157 L 100 175 L 86 157 L 64 165 L 62 142 L 40 136 L 47 116 L 30 100 L 47 84 L 40 64 L 62 58 L 64 35 L 86 43 Z"
        fill={`url(#${innerId})`}
      />
      <path
        d="M 100 68 L 109 90 L 132 90 L 114 105 L 121 128 L 100 114 L 79 128 L 86 105 L 68 90 L 91 90 Z"
        fill="#FFFFFF"
      />
      <ellipse cx="78" cy="70" rx="18" ry="10" fill="#FFFFFF" opacity="0.4" />
    </svg>
  );
};
