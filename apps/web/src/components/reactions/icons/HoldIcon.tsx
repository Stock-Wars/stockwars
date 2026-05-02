import type { FC } from 'react';

type Props = { size?: number; className?: string };

export const HoldIcon: FC<Props> = ({ size = 16, className }) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 32 32"
    className={className}
    aria-hidden="true"
    focusable="false"
  >
    <g transform="translate(16, 16)">
      <path d="M 0 -11 L 10 -3 L 0 13 L -10 -3 Z" fill="#C4FF00" />
      <path d="M 0 -11 L -5 -3 L 0 -1.5 L 5 -3 Z" fill="#E8FF6B" />
      <path d="M -5 -3 L 0 13 L 0 -1.5 Z" fill="#9BCC00" />
    </g>
  </svg>
);
