import { STARTING_BALANCE_CENTS } from '@stockwars/config';
import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';
import { setClerkClientForTesting } from '../../lib/clerk.js';
import { prisma } from '../../lib/prisma.js';
import { provisionUserFromClerk, syncUserFromClerk } from '../provision.js';
import { uniqueSuffix } from './_helpers.js';

const TEST_PREFIX = 'test_provision_';

type FakeClerkUser = {
  id: string;
  username: string;
  primaryEmailAddress: { emailAddress: string } | null;
  emailAddresses: { emailAddress: string }[];
  unsafeMetadata: Record<string, unknown>;
};

function fakeClerkClient(getUserImpl: (clerkId: string) => Promise<FakeClerkUser>) {
  // Cast to any because we only use a single endpoint here — full ClerkClient
  // shape is huge and irrelevant.
  // biome-ignore lint/suspicious/noExplicitAny: test fake; only `users.getUser` is exercised
  return { users: { getUser: getUserImpl } } as any;
}

async function cleanup() {
  await prisma.transaction.deleteMany({
    where: { user: { username: { startsWith: TEST_PREFIX } } },
  });
  await prisma.user.deleteMany({ where: { username: { startsWith: TEST_PREFIX } } });
}

beforeEach(cleanup);
afterEach(() => setClerkClientForTesting(null));
afterAll(async () => {
  await cleanup();
  await prisma.$disconnect();
});

describe('provisionUserFromClerk', () => {
  it('creates a guest User row + signup bonus on first call', async () => {
    const clerkId = `clerk_${uniqueSuffix()}`;
    const username = `${TEST_PREFIX}${uniqueSuffix()}`.slice(0, 30);
    const email = `guest_${uniqueSuffix()}@stockwars.app`;
    setClerkClientForTesting(
      fakeClerkClient(async () => ({
        id: clerkId,
        username,
        primaryEmailAddress: { emailAddress: email },
        emailAddresses: [{ emailAddress: email }],
        unsafeMetadata: {},
      })),
    );

    const result = await provisionUserFromClerk(clerkId);
    expect(result).not.toBeNull();
    expect(result?.justCreated).toBe(true);
    const user = result?.user;
    expect(user?.cashBalance).toBe(STARTING_BALANCE_CENTS);
    expect(user?.accountClaimedAt).toBeNull(); // guest email
    expect(user?.referralCode).toMatch(/^[A-Z0-9]{8,10}$/);
    expect(user?.firstSessionAt).toBeInstanceOf(Date);

    const tx = await prisma.transaction.findFirst({
      where: { userId: user?.id, reason: 'SIGNUP_BONUS' },
    });
    expect(tx?.amountCents).toBe(STARTING_BALANCE_CENTS);
    expect(tx?.externalRef).toBe(`clerk:user.created:${clerkId}`);
  });

  it('marks a non-guest email as already claimed at provision time', async () => {
    const clerkId = `clerk_${uniqueSuffix()}`;
    const username = `${TEST_PREFIX}${uniqueSuffix()}`.slice(0, 30);
    const email = `${username}@example.com`;
    setClerkClientForTesting(
      fakeClerkClient(async () => ({
        id: clerkId,
        username,
        primaryEmailAddress: { emailAddress: email },
        emailAddresses: [{ emailAddress: email }],
        unsafeMetadata: {},
      })),
    );

    const result = await provisionUserFromClerk(clerkId);
    expect(result?.user.accountClaimedAt).toBeInstanceOf(Date);
    expect(result?.justCreated).toBe(true);
  });

  it('is idempotent: second call returns the same row, no double bonus', async () => {
    const clerkId = `clerk_${uniqueSuffix()}`;
    const username = `${TEST_PREFIX}${uniqueSuffix()}`.slice(0, 30);
    const email = `guest_${uniqueSuffix()}@stockwars.app`;
    setClerkClientForTesting(
      fakeClerkClient(async () => ({
        id: clerkId,
        username,
        primaryEmailAddress: { emailAddress: email },
        emailAddresses: [{ emailAddress: email }],
        unsafeMetadata: {},
      })),
    );

    const a = await provisionUserFromClerk(clerkId);
    const b = await provisionUserFromClerk(clerkId);
    expect(a?.user.id).toBe(b?.user.id);
    // First call materializes the row; the second is a steady-state lookup.
    expect(a?.justCreated).toBe(true);
    expect(b?.justCreated).toBe(false);

    const txs = await prisma.transaction.findMany({
      where: { userId: a?.user.id, reason: 'SIGNUP_BONUS' },
    });
    expect(txs).toHaveLength(1);

    const users = await prisma.user.findMany({ where: { clerkId } });
    expect(users).toHaveLength(1);
  });

  it('handles concurrent provisioning: one row, one bonus', async () => {
    const clerkId = `clerk_${uniqueSuffix()}`;
    const username = `${TEST_PREFIX}${uniqueSuffix()}`.slice(0, 30);
    const email = `guest_${uniqueSuffix()}@stockwars.app`;
    setClerkClientForTesting(
      fakeClerkClient(async () => ({
        id: clerkId,
        username,
        primaryEmailAddress: { emailAddress: email },
        emailAddresses: [{ emailAddress: email }],
        unsafeMetadata: {},
      })),
    );

    const results = await Promise.allSettled([
      provisionUserFromClerk(clerkId),
      provisionUserFromClerk(clerkId),
      provisionUserFromClerk(clerkId),
    ]);
    const successes = results.filter((r) => r.status === 'fulfilled');
    // At least one must succeed; serializable retries can throw on conflict
    // but the row + bonus must be present and unique once the dust settles.
    expect(successes.length).toBeGreaterThanOrEqual(1);

    const users = await prisma.user.findMany({ where: { clerkId } });
    expect(users).toHaveLength(1);
    const txs = await prisma.transaction.findMany({
      where: { userId: users[0]?.id, reason: 'SIGNUP_BONUS' },
    });
    expect(txs).toHaveLength(1);
  });
});

describe('syncUserFromClerk', () => {
  it('flips accountClaimedAt when a guest adds a real email in Clerk', async () => {
    const clerkId = `clerk_${uniqueSuffix()}`;
    const username = `${TEST_PREFIX}${uniqueSuffix()}`.slice(0, 30);
    const guestEmail = `guest_${uniqueSuffix()}@stockwars.app`;
    setClerkClientForTesting(
      fakeClerkClient(async () => ({
        id: clerkId,
        username,
        primaryEmailAddress: { emailAddress: guestEmail },
        emailAddresses: [{ emailAddress: guestEmail }],
        unsafeMetadata: {},
      })),
    );
    const result = await provisionUserFromClerk(clerkId);
    expect(result?.user.accountClaimedAt).toBeNull();
    const user = result?.user;

    const realEmail = `${username}@example.com`;
    setClerkClientForTesting(
      fakeClerkClient(async () => ({
        id: clerkId,
        username,
        primaryEmailAddress: { emailAddress: realEmail },
        emailAddresses: [{ emailAddress: realEmail }],
        unsafeMetadata: {},
      })),
    );

    if (!user) throw new Error('user should have been provisioned');
    const updated = await syncUserFromClerk(user);
    expect(updated.email).toBe(realEmail);
    expect(updated.accountClaimedAt).toBeInstanceOf(Date);
  });
});
