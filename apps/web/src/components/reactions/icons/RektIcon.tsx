import type { FC } from 'react';

type Props = { size?: number; className?: string };

export const RektIcon: FC<Props> = ({ size = 16, className }) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 32 32"
    className={className}
    aria-hidden="true"
    focusable="false"
  >
    <g transform="translate(16, 16)">
      <path
        d="M -11 -2 Q -11 -14 0 -14 Q 11 -14 11 -2 L 11 5 Q 11 8 8 8 L 5 8 L 5 11 L -5 11 L -5 8 L -8 8 Q -11 8 -11 5 Z"
        fill="#F2F4FF"
      />
      <circle cx="-5" cy="-1" r="2.8" fill="#0A0E1A" />
      <circle cx="5" cy="-1" r="2.8" fill="#0A0E1A" />
      <path d="M -1.5 4 L 0 7 L 1.5 4 Z" fill="#0A0E1A" />
    </g>
  </svg>
);
