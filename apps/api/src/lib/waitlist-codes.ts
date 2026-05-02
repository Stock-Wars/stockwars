import { randomBytes } from 'node:crypto';
import type { Prisma, PrismaClient } from '@stockwars/db';

// URL-safe lowercase alphanumeric. Distinct namespace from User
// referral codes (uppercase A-Z 0-9) so a code from one system
// can't be silently consumed by the other.
const ALPHA = 'abcdefghijkmnpqrstuvwxyz23456789';

function pickFrom(set: string, byte: number): string {
  return set.charAt(byte % set.length);
}

export function generateWaitlistCode(length = 8): string {
  const bytes = randomBytes(length);
  let out = '';
  for (let i = 0; i < length; i++) out += pickFrom(ALPHA, bytes[i] ?? 0);
  return out;
}

export async function generateUniqueWaitlistCode(
  client: PrismaClient | Prisma.TransactionClient,
): Promise<string> {
  for (let i = 0; i < 8; i++) {
    const code = generateWaitlistCode();
    const taken = await client.waitlistEntry.findUnique({ where: { referralCode: code } });
    if (!taken) return code;
  }
  // Vanishingly unlikely; bump length so the next attempt is essentially
  // certain to succeed.
  return generateWaitlistCode(10);
}

export function isValidWaitlistCode(code: string): boolean {
  return /^[a-z0-9]{6,12}$/.test(code);
}
