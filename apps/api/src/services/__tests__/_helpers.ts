import { randomUUID } from 'node:crypto';

export function uniqueSuffix(): string {
  // Combine UUID bytes with high-res time so two parallel test files can't
  // collide on username or referralCode.
  return `${randomUUID().replace(/-/g, '')}${process.hrtime.bigint().toString(36)}`;
}

export function uniqueReferralCode(): string {
  return uniqueSuffix()
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 8);
}
