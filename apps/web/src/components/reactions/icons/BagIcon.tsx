import type { FC } from 'react';

type Props = { size?: number; className?: string };

export const BagIcon: FC<Props> = ({ size = 16, className }) => (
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
        d="M -9 -14 Q -7 -9 -5.5 -6 L 5.5 -6 Q 7 -9 9 -14 Q 5.5 -12 2.5 -13 Q 0 -14 -2.5 -13 Q -5.5 -12 -9 -14 Z"
        fill="#FBBF24"
      />
      <path d="M -5.5 -13 L -5 -7" stroke="#D89412" strokeWidth="0.5" fill="none" />
      <path d="M -2 -13.5 L -2 -7" stroke="#D89412" strokeWidth="0.5" fill="none" />
      <path d="M 2 -13.5 L 2 -7" stroke="#D89412" strokeWidth="0.5" fill="none" />
      <path d="M 5.5 -13 L 5 -7" stroke="#D89412" strokeWidth="0.5" fill="none" />
      <rect x="-7" y="-6.5" width="14" height="2.8" rx="0.7" fill="#E0A920" />
      <path
        d="M -7 -3.5 Q -12.5 -1 -12.5 5.5 Q -12.5 12.5 -5.5 14 Q 0 14.5 5.5 14 Q 12.5 12.5 12.5 5.5 Q 12.5 -1 7 -3.5 Z"
        fill="#FBBF24"
      />
      <path d="M -4 -3.5 Q -5.5 0 -7 4" stroke="#D89412" strokeWidth="0.4" fill="none" />
      <path d="M 4 -3.5 Q 5.5 0 7 4" stroke="#D89412" strokeWidth="0.4" fill="none" />
      <path
        d="M 7 -3.5 Q 12.5 -1 12.5 5.5 Q 12.5 12.5 5.5 14 Q 8.5 11 10 5.5 Q 10 0 8.5 -3 Z"
        fill="#D89412"
        opacity="0.5"
      />
      <text
        x="0"
        y="8"
        textAnchor="middle"
        fontFamily="Space Grotesk, sans-serif"
        fontSize="11"
        fontWeight="700"
        fill="#0A0E1A"
      >
        $
      </text>
    </g>
  </svg>
);
