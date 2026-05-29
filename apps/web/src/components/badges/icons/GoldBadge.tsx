import type { FC } from 'react';
import { useId } from 'react';
import type { BadgeIconProps } from './types';

/**
 * Phase 7 follow-on: Gold prestige badge SVG.
 *
 * Gold radial face (cream → amber → deep brown) with a 5-peak crown
 * glyph in the same deep brown. Specular at 0.45 matches Silver's
 * sheen — the bigger visual difference is the warmer face palette.
 */
export const GoldBadge: FC<BadgeIconProps> = ({ size = 32, className, title = 'Gold' }) => {
  const id = useId();
  const faceId = `gd-face-${id}`;
  const innerId = `gd-inner-${id}`;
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
          <stop offset="0%" stopColor="#FFF4D1" />
          <stop offset="55%" stopColor="#FCD34D" />
          <stop offset="100%" stopColor="#92400E" />
        </radialGradient>
        <radialGradient id={innerId} cx="50%" cy="55%" r="60%">
          <stop offset="0%" stopColor="#3D2208" stopOpacity="0" />
          <stop offset="100%" stopColor="#3D2208" stopOpacity="0.45" />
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
      <path d="M 70 118 L 76 84 L 88 104 L 100 78 L 112 104 L 124 84 L 130 118 Z" fill="#3D2208" />
      <ellipse cx="78" cy="70" rx="18" ry="10" fill="#FFFFFF" opacity="0.45" />
    </svg>
  );
};
