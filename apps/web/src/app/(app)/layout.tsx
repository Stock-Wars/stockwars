import { AppShell } from '@/components/shell/AppShell';
import type { Metadata } from 'next';
import type { ReactNode } from 'react';

// Every route in this group is auth-gated, personalized, or
// otherwise not search-meaningful. Block crawlers from both
// indexing and following links so internal user pages can't leak
// into Google via a stray external link or social share.
export const metadata: Metadata = {
  robots: { index: false, follow: false },
};

/**
 * Wraps every signed-in / guest in-app route with the persistent
 * shell (sidebar on desktop, bottom tabs on mobile, contextual top
 * bars on both). The (app) route group has no effect on URLs — pages
 * placed under `app/(app)/markets/page.tsx` still resolve at `/markets`.
 *
 * Marketing/auth surfaces live in `(marketing)` and don't get this shell.
 */
export default function AppGroupLayout({ children }: { children: ReactNode }) {
  return <AppShell>{children}</AppShell>;
}
