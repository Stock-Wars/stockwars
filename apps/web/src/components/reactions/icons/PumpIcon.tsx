import type { FC } from 'react';

type Props = { size?: number; className?: string };

export const PumpIcon: FC<Props> = ({ size = 16, className }) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 32 32"
    className={className}
    aria-hidden="true"
    focusable="false"
  >
    <g transform="translate(16, 16)">
      <line x1="0" y1="-14" x2="0" y2="-8" stroke="#34D399" strokeWidth="1.5" />
      <rect x="-6" y="-8" width="12" height="14" fill="#34D399" />
      <line x1="0" y1="6" x2="0" y2="12" stroke="#34D399" strokeWidth="1.5" />
    </g>
  </svg>
);
