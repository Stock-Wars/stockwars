import type { FC } from 'react';
import { useId } from 'react';
import type { BadgeIconProps } from './types';

/**
 * Phase 7 follow-on: Bronze prestige badge SVG.
 *
 * 24-point starburst, bronze-to-deep-bronze radial face, single
 * 5-point embossed star. The drop shadow + inner-shadow vignette
 * give the metal a tactile feel without external assets.
 *
 * Gradient ids are unique per instance via React.useId() — multiple
 * badges on the same page would otherwise collide and pick up each
 * other's fills.
 */
export const BronzeBadge: FC<BadgeIconProps> = ({ size = 32, className, title = 'Bronze' }) => {
  const id = useId();
  const faceId = `bz-face-${id}`;
  const innerId = `bz-inner-${id}`;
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
          <stop offset="0%" stopColor="#F5C896" />
          <stop offset="55%" stopColor="#CD7F32" />
          <stop offset="100%" stopColor="#6B3410" />
        </radialGradient>
        <radialGradient id={innerId} cx="50%" cy="55%" r="60%">
          <stop offset="0%" stopColor="#3D1F08" stopOpacity="0" />
          <stop offset="100%" stopColor="#3D1F08" stopOpacity="0.5" />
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
        d="M 100 72 L 108 90 L 128 90 L 112 103 L 118 122 L 100 111 L 82 122 L 88 103 L 72 90 L 92 90 Z"
        fill="#3D1F08"
      />
      <ellipse cx="78" cy="70" rx="18" ry="10" fill="#FFFFFF" opacity="0.35" />
    </svg>
  );
};
