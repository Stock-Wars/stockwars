import type { FC } from 'react';
import { useId } from 'react';
import type { BadgeIconProps } from './types';

/**
 * Phase 7 follow-on: Platinum prestige badge SVG.
 *
 * Cool blue radial face (sky → cyan → deep navy) with a faceted
 * diamond glyph. Specular at 0.5 — the highest of the non-Mythic
 * tiers — sells the polished-platinum sheen.
 */
export const PlatinumBadge: FC<BadgeIconProps> = ({ size = 32, className, title = 'Platinum' }) => {
  const id = useId();
  const faceId = `pt-face-${id}`;
  const innerId = `pt-inner-${id}`;
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 200 200"
      className={className}
      role="img"
      aria-label={title}
      focusable="false"
    >
      <title>{title}</title>
      <defs>
        <radialGradient id={faceId} cx="40%" cy="35%" r="70%">
          <stop offset="0%" stopColor="#F0F9FF" />
          <stop offset="40%" stopColor="#7DD3FC" />
          <stop offset="100%" stopColor="#0C4A6E" />
        </radialGradient>
        <radialGradient id={innerId} cx="50%" cy="55%" r="60%">
          <stop offset="0%" stopColor="#082F49" stopOpacity="0" />
          <stop offset="100%" stopColor="#082F49" stopOpacity="0.45" />
        </radialGradient>
      </defs>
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
      <path d="M 100 72 L 122 92 L 100 128 L 78 92 Z" fill="#082F49" />
      <ellipse cx="78" cy="70" rx="18" ry="10" fill="#FFFFFF" opacity="0.5" />
    </svg>
  );
};
