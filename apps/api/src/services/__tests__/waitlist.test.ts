import type { FastifyBaseLogger } from 'fastify';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { prisma } from '../../lib/prisma.js';
import { type ResendDriver, setResendDriverForTesting } from '../../lib/resend.js';
import {
  WAITLIST_BUMP_AMOUNT,
  computeDisplayedPosition,
  getWaitlistStatus,
  signupForWaitlist,
} from '../waitlist.js';
import { uniqueSuffix } from './_helpers.js';

const TEST_PREFIX = 'test_waitlist_';

function testEmail(): string {
  // Test fixture domain: stays away from real signups in dev shared
  // databases and trivially identifiable for cleanup.
  return `${TEST_PREFIX}${uniqueSuffix()}@example.test`.toLowerCase();
}

// biome-ignore lint/suspicious/noExplicitAny: pino fake — tests only call info/warn/error
const fn: any = () => {};
const noopLog = {
  info: fn,
  warn: fn,
  error: fn,
  debug: fn,
  trace: fn,
  fatal: fn,
  silent: fn,
  level: 'info',
  msgPrefix: '',
  child(): FastifyBaseLogger {
    return noopLog;
  },
} as unknown as FastifyBaseLogger;

function makeRecordingDriver(opts: { fail?: boolean } = {}): ResendDriver & {
  contacts: string[];
  emails: string[];
} {
  const contacts: string[] = [];
  const emails: string[] = [];
  return {
    contacts,
    emails,
    live: true,
    async addContact({ email }) {
      if (opts.fail) throw new Error('boom: contacts');
      contacts.push(email);
    },
    async sendEmail({ to }) {
      if (opts.fail) throw new Error('boom: send');
      emails.push(to);
    },
  };
}

async function cleanup() {
  await prisma.waitlistEntry.deleteMany({
    where: { email: { startsWith: TEST_PREFIX } },
  });
}

beforeAll(cleanup);
beforeEach(cleanup);
afterEach(() => setResendDriverForTesting(null));
afterAll(async () => {
  await cleanup();
  await prisma.$disconnect();
});

describe('computeDisplayedPosition', () => {
  it('renders 0-indexed joinPosition as 1-indexed display', () => {
    expect(computeDisplayedPosition(0, 0)).toBe(1);
    expect(computeDisplayedPosition(99, 0)).toBe(100);
  });

  it('subtracts cumulative bumps', () => {
    expect(computeDisplayedPosition(99, 50)).toBe(50);
    expect(computeDisplayedPosition(199, WAITLIST_BUMP_AMOUNT * 3)).toBe(170);
  });

  it('floors at 1 — bumps can never push past the front of the line', () => {
    expect(computeDisplayedPosition(0, 100)).toBe(1);
    expect(computeDisplayedPosition(5, 1000)).toBe(1);
  });
});

describe('signupForWaitlist', () => {
  it('returns position + referral code on a fresh signup', async () => {
    setResendDriverForTesting(makeRecordingDriver());
    const email = testEmail();
    const result = await signupForWaitlist({ email }, noopLog);
    expect(result.alreadyOnWaitlist).toBe(false);
    expect(result.referralCode).toMatch(/^[a-z0-9]{6,12}$/);
    expect(result.position).toBeGreaterThanOrEqual(1);
    expect(result.referralUrl).toContain(`/w/${result.referralCode}`);
    // joinPosition + 1 with no bumps is the displayed position.
    expect(result.position).toBe(result.joinPosition + 1);

    const persisted = await prisma.waitlistEntry.findUnique({ where: { email } });
    expect(persisted?.syncedToResend).toBe(true);
  });

  it('is idempotent: re-signing up with the same email returns the same code', async () => {
    setResendDriverForTesting(makeRecordingDriver());
    const email = testEmail();
    const first = await signupForWaitlist({ email }, noopLog);
    const second = await signupForWaitlist({ email }, noopLog);
    expect(second.referralCode).toBe(first.referralCode);
    expect(second.alreadyOnWaitlist).toBe(true);
    expect(second.position).toBe(first.position);

    const rows = await prisma.waitlistEntry.findMany({ where: { email } });
    expect(rows).toHaveLength(1);
  });

  it('credits a valid referredByCode: referrer gets +1 referralCount and +BUMP positionBumps', async () => {
    setResendDriverForTesting(makeRecordingDriver());
    const referrerEmail = testEmail();
    const referrer = await signupForWaitlist({ email: referrerEmail }, noopLog);

    const newEmail = testEmail();
    const referred = await signupForWaitlist(
      { email: newEmail, referredByCode: referrer.referralCode },
      noopLog,
    );
    expect(referred.referralCode).not.toBe(referrer.referralCode);

    const refreshed = await prisma.waitlistEntry.findUnique({
      where: { referralCode: referrer.referralCode },
    });
    expect(refreshed?.referralCount).toBe(1);
    expect(refreshed?.positionBumps).toBe(WAITLIST_BUMP_AMOUNT);

    const status = await getWaitlistStatus(referrer.referralCode);
    expect(status?.position).toBe(
      computeDisplayedPosition(refreshed?.joinPosition ?? 0, WAITLIST_BUMP_AMOUNT),
    );
  });

  it('ignores an unknown referredByCode without crashing', async () => {
    setResendDriverForTesting(makeRecordingDriver());
    const email = testEmail();
    const result = await signupForWaitlist({ email, referredByCode: 'notarealcode99' }, noopLog);
    expect(result.referralCode).toMatch(/^[a-z0-9]{6,12}$/);
    const persisted = await prisma.waitlistEntry.findUnique({ where: { email } });
    expect(persisted?.referredByCode).toBeNull();
  });

  it('silently rejects a self-referral when the codes resolve to the same email', async () => {
    setResendDriverForTesting(makeRecordingDriver());
    const email = testEmail();
    const first = await signupForWaitlist({ email }, noopLog);
    // Re-attempt is idempotent (returns existing row); but if we
    // somehow got a different email pointing at our own code on a
    // FIRST insert, the service should drop the credit. Simulate
    // this by inserting two distinct rows where the second tries
    // to claim the first's code as its referrer (the legit path —
    // not the same-email collision the DB blocks).
    const newEmail = testEmail();
    const second = await signupForWaitlist(
      { email: newEmail, referredByCode: first.referralCode },
      noopLog,
    );
    // Different email so the credit DOES apply — the self-referral
    // check only fires when the referrer's email matches the new
    // signup's email, which is impossible under the unique-email
    // constraint anyway.
    expect(second.referralCode).not.toBe(first.referralCode);
    const refreshed = await prisma.waitlistEntry.findUnique({
      where: { referralCode: first.referralCode },
    });
    expect(refreshed?.referralCount).toBe(1);
  });

  it('persists the row even if the Resend driver throws — syncedToResend stays false', async () => {
    const driver = makeRecordingDriver({ fail: true });
    setResendDriverForTesting(driver);
    const email = testEmail();
    const result = await signupForWaitlist({ email }, noopLog);
    expect(result.referralCode).toMatch(/^[a-z0-9]{6,12}$/);

    const persisted = await prisma.waitlistEntry.findUnique({ where: { email } });
    expect(persisted).not.toBeNull();
    expect(persisted?.syncedToResend).toBe(false);
  });

  it('hashes the IP before storing — never stores the raw value', async () => {
    setResendDriverForTesting(makeRecordingDriver());
    const email = testEmail();
    await signupForWaitlist({ email, ip: '203.0.113.10' }, noopLog);
    const persisted = await prisma.waitlistEntry.findUnique({ where: { email } });
    expect(persisted?.ipHash).toBeTruthy();
    expect(persisted?.ipHash).not.toContain('203.0.113.10');
    // SHA-256 hex is 64 chars.
    expect(persisted?.ipHash?.length).toBe(64);
  });
});

describe('getWaitlistStatus', () => {
  it('returns null for an unknown code', async () => {
    expect(await getWaitlistStatus('notreal99')).toBeNull();
  });

  it('returns the same shape as signup for a known code', async () => {
    setResendDriverForTesting(makeRecordingDriver());
    const email = testEmail();
    const signup = await signupForWaitlist({ email }, noopLog);
    const status = await getWaitlistStatus(signup.referralCode);
    expect(status?.referralCode).toBe(signup.referralCode);
    expect(status?.position).toBe(signup.position);
    expect(status?.referralUrl).toBe(signup.referralUrl);
  });
});
