import { BillingShell } from './billing-shell';

// Stripe Checkout sessions can't be created at build time, and the
// shell reads useUser() — same dynamic posture as the rest of /settings.
export const dynamic = 'force-dynamic';

export default function BillingPage() {
  return <BillingShell />;
}
