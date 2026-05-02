import { randomBytes } from 'node:crypto';
import type { Prisma, PrismaClient } from '@stockwars/db';

const ALPHA = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';

function pickFrom(set: string, byte: number): string {
  return set.charAt(byte % set.length);
}

export function generateReferralCode(length = 8): string {
  const bytes = randomBytes(length);
  let out = '';
  for (let i = 0; i < length; i++) out += pickFrom(ALPHA, bytes[i] ?? 0);
  return out;
}

/**
 * Generate a referral code that's unique vs every existing User row.
 * Tries 8 candidates at the default 8-char length, then bumps to 10
 * chars if the first batch collided. Accepts a Prisma client
 * (`PrismaClient` for steady-state callers, `TransactionClient` for
 * code paths that need to read inside an open transaction — like
 * the trade-flow rotation when a referral is consumed).
 */
export async function generateUniqueReferralCode(
  client: PrismaClient | Prisma.TransactionClient,
): Promise<string> {
  for (let i = 0; i < 8; i++) {
    const code = generateReferralCode();
    const taken = await client.user.findUnique({ where: { referralCode: code } });
    if (!taken) return code;
  }
  // Vanishingly unlikely; the longer code makes the next attempt
  // essentially certain to succeed.
  return generateReferralCode(10);
}

export function generateGuestUsername(digits = 4): string {
  // trader_XXXX with `digits` random base-10 digits.
  const max = 10 ** digits;
  const n = Math.floor(Math.random() * max);
  return `trader_${n.toString().padStart(digits, '0')}`;
}

export function generateGuestPassword(): string {
  const set = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789!@#$%^&*';
  const bytes = randomBytes(40);
  let out = '';
  for (let i = 0; i < 40; i++) out += pickFrom(set, bytes[i] ?? 0);
  return out;
}

export function isGuestEmail(email: string | null | undefined, domain: string): boolean {
  if (!email) return false;
  return email.startsWith('guest_') && email.endsWith(`@${domain}`);
}
