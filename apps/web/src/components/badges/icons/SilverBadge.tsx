import type { FC } from 'react';
import { useId } from 'react';
import type { BadgeIconProps } from './types';

/**
 * Phase 7 follow-on: Silver prestige badge SVG.
 *
 * Same 24-point starburst as the other tiers, silver radial face,
 * a bold checkmark glyph (stroke-only, not fill). Specular highlight
 * sits brighter (opacity 0.45 vs Bronze's 0.35) — silver reads as a
 * cooler, more reflective metal.
 */
export const SilverBadge: FC<BadgeIconProps> = ({ size = 32, className, title = 'Silver' }) => {
  const id = useId();
  const faceId = `sv-face-${id}`;
  const innerId = `sv-inner-${id}`;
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
          <stop offset="0%" stopColor="#FFFFFF" />
          <stop offset="55%" stopColor="#D8DCE3" />
          <stop offset="100%" stopColor="#5B6271" />
        </radialGradient>
        <radialGradient id={innerId} cx="50%" cy="55%" r="60%">
          <stop offset="0%" stopColor="#2D3340" stopOpacity="0" />
          <stop offset="100%" stopColor="#2D3340" stopOpacity="0.4" />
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
      <path
        d="M 76 100 L 92 116 L 126 82"
        stroke="#2D3340"
        strokeWidth="11"
        strokeLinecap="round"
        strokeLinejoin="round"
        fill="none"
      />
      <ellipse cx="78" cy="70" rx="18" ry="10" fill="#FFFFFF" opacity="0.45" />
    </svg>
  );
};
