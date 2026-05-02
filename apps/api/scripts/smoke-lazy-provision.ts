// End-to-end smoke test for lazy provisioning.
// Assumes the API is running on http://localhost:3002.
import { prisma } from '../src/lib/prisma.js';
import { provisionUserFromClerk } from '../src/services/provision.js';

const baseUrl = 'http://localhost:3002';

const r = await fetch(`${baseUrl}/api/auth/create-guest`, {
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: '{}',
});
const body = (await r.json()) as { ticket: string; userId: string; username: string };
console.log('create-guest:', r.status, body);
if (r.status !== 200) process.exit(1);
const clerkId = body.userId;

const provisioned = await provisionUserFromClerk(clerkId);
const user = provisioned?.user;
console.log('provisioned user:', {
  id: user?.id,
  username: user?.username,
  balance: user?.cashBalance?.toString(),
  claimed: user?.accountClaimedAt,
  firstSession: user?.firstSessionAt,
  justCreated: provisioned?.justCreated,
});

const tx = await prisma.transaction.findFirst({
  where: { userId: user?.id, reason: 'SIGNUP_BONUS' },
});
console.log('signup bonus tx:', {
  amount: tx?.amountCents?.toString(),
  externalRef: tx?.externalRef,
});

const expectedRef = `clerk:user.created:${clerkId}`;
const ok =
  user?.cashBalance === 1_000_000n &&
  tx?.externalRef === expectedRef &&
  tx?.amountCents === 1_000_000n;
console.log(ok ? 'PASS' : 'FAIL');
await prisma.$disconnect();
process.exit(ok ? 0 : 1);
