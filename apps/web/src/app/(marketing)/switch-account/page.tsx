import type { Metadata } from 'next';
import { SwitchAccountShell } from './switch-account-shell';

// Auth-agnostic page: an already-signed-in user lands here from the
// user menu or settings; a signed-out visitor can still see their
// past identities so a refresh / cookie-clear doesn't lock them out
// of the quick-pick. No SSR data fetch — the known-accounts list is
// strictly localStorage.
export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Switch account',
  robots: { index: false, follow: false },
};

export default function SwitchAccountPage() {
  return <SwitchAccountShell />;
}
