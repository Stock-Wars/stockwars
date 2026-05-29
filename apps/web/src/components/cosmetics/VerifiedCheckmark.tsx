import { cn } from '@/lib/utils';
import { BadgeCheck } from 'lucide-react';
import type { FC } from 'react';

/**
 * Phase 7: lime checkmark next to the ticker on any stock card whose
 * creator was VIP at create time. Persists across the creator's VIP
 * lapses (intentional — punishing the stock for the creator's payment
 * lapse feels bad). Always renders the same brand-lime fill, regardless
 * of the creator's current cosmetic palette — the badge stands for
 * "verified," not "this user's color."
 *
 * Sized to sit inline with body / mono text. May 2026 hardening:
 * default bumped to 20 (was 14) — the smaller size washed out next
 * to bigger tickers and stock-card titles. Tighter callsites (e.g.
 * comment author lines) can opt into 14 explicitly.
 */

export type VerifiedCheckmarkProps = {
  size?: number;
  className?: string;
};

export const VerifiedCheckmark: FC<VerifiedCheckmarkProps> = ({ size = 20, className }) => (
  <BadgeCheck
    size={size}
    className={cn('inline-block shrink-0 align-middle text-brand-lime', className)}
    aria-label="Verified creator"
    role="img"
    focusable="false"
  />
);
