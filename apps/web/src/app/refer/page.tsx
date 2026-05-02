import { ReferShell } from './refer-shell';

// Phase 5: dedicated referral hub. The lightweight cards in
// app-shell + profile-shell stay as on-ramps; this page is the
// focused destination — big share buttons, full payout history,
// total earnings counter.
export const dynamic = 'force-dynamic';

export default function ReferPage() {
  return <ReferShell />;
}
