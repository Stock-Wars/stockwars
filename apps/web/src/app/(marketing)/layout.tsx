import type { ReactNode } from 'react';

/**
 * No shell — marketing/landing/auth surfaces are full-bleed and run
 * their own page-specific chrome. This group exists to keep those
 * routes structurally separate from the (app) group, not to add
 * additional layout.
 */
export default function MarketingGroupLayout({ children }: { children: ReactNode }) {
  return <>{children}</>;
}
