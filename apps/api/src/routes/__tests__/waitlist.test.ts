import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { prisma } from '../../lib/prisma.js';
import { type ResendDriver, setResendDriverForTesting } from '../../lib/resend.js';
import { buildApp } from '../../server.js';
import { uniqueSuffix } from '../../services/__tests__/_helpers.js';

const TEST_PREFIX = 'test_waitlist_route_';

function recordingDriver(): ResendDriver {
  return {
    live: true,
    async addContact() {},
    async sendEmail() {},
  };
}

async function cleanup() {
  await prisma.waitlistEntry.deleteMany({
    where: { email: { startsWith: TEST_PREFIX } },
  });
}

beforeAll(cleanup);
beforeEach(() => {
  setResendDriverForTesting(recordingDriver());
});
afterEach(async () => {
  setResendDriverForTesting(null);
  await cleanup();
});
afterAll(async () => {
  await cleanup();
  await prisma.$disconnect();
});

function uniqueEmail(): string {
  return `${TEST_PREFIX}${uniqueSuffix()}@example.test`.toLowerCase();
}

describe('POST /api/waitlist/signup rate limiting', () => {
  it('returns 429 on the 6th sequential request from the same IP within a minute', async () => {
    const app = await buildApp();
    try {
      // Sequential — racing parallel requests through the in-memory
      // limiter triggers a different code path (counter contention)
      // that's unrelated to the cap we're verifying. The realistic
      // brute-force pattern is sequential anyway.
      const statuses: number[] = [];
      for (let i = 0; i < 6; i++) {
        const res = await app.inject({
          method: 'POST',
          url: '/api/waitlist/signup',
          payload: { email: uniqueEmail() },
        });
        statuses.push(res.statusCode);
      }
      // First 5 succeed, the 6th is rate-limited.
      expect(statuses.slice(0, 5).every((s) => s === 200)).toBe(true);
      expect(statuses[5]).toBe(429);
    } finally {
      await app.close();
    }
  });
});
