import type { FC } from 'react';

type Props = { size?: number; className?: string };

export const SendIcon: FC<Props> = ({ size = 16, className }) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 32 32"
    className={className}
    aria-hidden="true"
    focusable="false"
  >
    <g transform="translate(16, 16)">
      <path d="M 0 -12 L 6 -2 L -6 -2 Z" fill="#C4FF00" />
      <rect x="-6" y="-2" width="12" height="14" fill="#C4FF00" />
      <circle cx="0" cy="2" r="2.5" fill="#0A0E1A" />
      <path d="M -6 8 L -11 14 L -6 12 Z" fill="#C4FF00" />
      <path d="M 6 8 L 11 14 L 6 12 Z" fill="#C4FF00" />
      <path
        d="M -5 12 L -6 18 L -3 16 L -1.5 22 L 0 17 L 1.5 22 L 3 16 L 6 18 L 5 12 Z"
        fill="#FBBF24"
      />
      <path d="M -3 14 L -2 20 L 0 17 L 2 20 L 3 14 Z" fill="#FCD34D" />
    </g>
  </svg>
);
