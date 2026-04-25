import { STARTING_BALANCE_CENTS } from '@stockwars/config';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { prisma } from '../../lib/prisma.js';
import { uniqueSuffix } from '../../services/__tests__/_helpers.js';
import { handleEvent } from '../webhooks.js';

const TEST_PREFIX = 'test_wh_';

async function cleanup() {
  await prisma.transaction.deleteMany({
    where: { user: { username: { startsWith: TEST_PREFIX } } },
  });
  await prisma.user.deleteMany({ where: { username: { startsWith: TEST_PREFIX } } });
}

beforeEach(cleanup);
afterAll(async () => {
  await cleanup();
  await prisma.$disconnect();
});

function userPayload(opts: { id?: string; email: string; username: string }) {
  return {
    id: opts.id ?? `clerk_${uniqueSuffix()}`,
    username: opts.username,
    primary_email_address_id: 'em1',
    email_addresses: [{ id: 'em1', email_address: opts.email }],
  };
}

describe('Clerk webhook handler', () => {
  it('user.created provisions a guest user with starting balance and signup audit row', async () => {
    const username = `${TEST_PREFIX}${uniqueSuffix()}`.slice(0, 30);
    const data = userPayload({ email: `guest_${uniqueSuffix()}@stockwars.app`, username });

    await handleEvent({ type: 'user.created', data });

    const user = await prisma.user.findUnique({ where: { clerkId: data.id } });
    expect(user).not.toBeNull();
    expect(user?.cashBalance).toBe(STARTING_BALANCE_CENTS);
    expect(user?.accountClaimedAt).toBeNull(); // guest
    expect(user?.referralCode).toMatch(/^[A-Z0-9]{8,10}$/);

    const tx = await prisma.transaction.findFirst({
      where: { userId: user?.id, reason: 'SIGNUP_BONUS' },
    });
    expect(tx?.amountCents).toBe(STARTING_BALANCE_CENTS);
  });

  it('user.created is idempotent on the externalRef', async () => {
    const username = `${TEST_PREFIX}${uniqueSuffix()}`.slice(0, 30);
    const data = userPayload({ email: `guest_${uniqueSuffix()}@stockwars.app`, username });

    await handleEvent({ type: 'user.created', data });
    await handleEvent({ type: 'user.created', data });

    const users = await prisma.user.findMany({ where: { clerkId: data.id } });
    expect(users).toHaveLength(1);
    const userId = users[0]?.id;
    expect(userId).toBeDefined();
    const txs = await prisma.transaction.findMany({
      where: { userId: userId ?? '', reason: 'SIGNUP_BONUS' },
    });
    expect(txs).toHaveLength(1);
  });

  it('user.created with a real (non-guest) email sets accountClaimedAt', async () => {
    const username = `${TEST_PREFIX}${uniqueSuffix()}`.slice(0, 30);
    const data = userPayload({ email: `${username}@example.com`, username });
    await handleEvent({ type: 'user.created', data });
    const user = await prisma.user.findUnique({ where: { clerkId: data.id } });
    expect(user?.accountClaimedAt).toBeInstanceOf(Date);
  });

  it('user.updated flips accountClaimedAt when guest adds a real email', async () => {
    const username = `${TEST_PREFIX}${uniqueSuffix()}`.slice(0, 30);
    const guestEmail = `guest_${uniqueSuffix()}@stockwars.app`;
    const data = userPayload({ email: guestEmail, username });
    await handleEvent({ type: 'user.created', data });

    const realEmail = `${username}@example.com`;
    const updated = userPayload({ id: data.id, email: realEmail, username });
    await handleEvent({ type: 'user.updated', data: updated });

    const user = await prisma.user.findUnique({ where: { clerkId: data.id } });
    expect(user?.email).toBe(realEmail);
    expect(user?.accountClaimedAt).toBeInstanceOf(Date);
  });

  it('user.deleted soft-deletes the user (ban + reason)', async () => {
    const username = `${TEST_PREFIX}${uniqueSuffix()}`.slice(0, 30);
    const data = userPayload({ email: `guest_${uniqueSuffix()}@stockwars.app`, username });
    await handleEvent({ type: 'user.created', data });
    await handleEvent({ type: 'user.deleted', data: { id: data.id } });

    const user = await prisma.user.findUnique({ where: { clerkId: data.id } });
    expect(user?.isBanned).toBe(true);
    expect(user?.banReason).toBe('self-deleted');
  });

  it('session.created updates lastSessionAt and sets firstSessionAt if null', async () => {
    const username = `${TEST_PREFIX}${uniqueSuffix()}`.slice(0, 30);
    const data = userPayload({ email: `guest_${uniqueSuffix()}@stockwars.app`, username });
    await handleEvent({ type: 'user.created', data });

    await prisma.user.updateMany({
      where: { clerkId: data.id },
      data: { firstSessionAt: null, lastSessionAt: null },
    });
    await handleEvent({ type: 'session.created', data: { user_id: data.id } });

    const user = await prisma.user.findUnique({ where: { clerkId: data.id } });
    expect(user?.firstSessionAt).toBeInstanceOf(Date);
    expect(user?.lastSessionAt).toBeInstanceOf(Date);
  });
});
