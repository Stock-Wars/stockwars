import { createHash } from 'node:crypto';
import { generateUniqueWaitlistCode, isValidWaitlistCode } from '@/lib/waitlist-server/codes';
import { getResendDriver } from '@/lib/waitlist-server/resend';
import { renderWaitlistWelcomeEmail } from '@/lib/waitlist-server/welcome-email';
import { prisma } from '@stockwars/db';

export const WAITLIST_BUMP_AMOUNT = 10;

export function computeDisplayedPosition(joinPosition: number, positionBumps: number): number {
  return Math.max(1, joinPosition + 1 - positionBumps);
}

export type WaitlistSignupInput = {
  email: string;
  referredByCode?: string | null;
  ip?: string | null;
  userAgent?: string | null;
};

export type WaitlistSignupResult = {
  position: number;
  joinPosition: number;
  referralCode: string;
  referralUrl: string;
  referralCount: number;
  totalSignups: number;
  alreadyOnWaitlist: boolean;
};

function buildReferralUrl(code: string): string {
  // APP_URL is set per-environment; the trailing-slash strip avoids
  // rendering `https://stockwars.app//w/abc` when the env value
  // already ends with `/`.
  const base = (process.env.APP_URL ?? 'http://localhost:3000').replace(/\/$/, '');
  return `${base}/w/${code}`;
}

function hashIp(ip: string): string {
  const salt = process.env.WAITLIST_IP_SALT ?? 'sw-waitlist-default-salt';
  return createHash('sha256').update(`${ip}${salt}`).digest('hex');
}

export async function signupForWaitlist(input: WaitlistSignupInput): Promise<WaitlistSignupResult> {
  const email = input.email.trim().toLowerCase();
  const cleanReferralCode =
    input.referredByCode && isValidWaitlistCode(input.referredByCode.trim().toLowerCase())
      ? input.referredByCode.trim().toLowerCase()
      : null;

  const existing = await prisma.waitlistEntry.findUnique({ where: { email } });
  if (existing) {
    const totalSignups = await prisma.waitlistEntry.count();
    return {
      position: computeDisplayedPosition(existing.joinPosition, existing.positionBumps),
      joinPosition: existing.joinPosition,
      referralCode: existing.referralCode,
      referralUrl: buildReferralUrl(existing.referralCode),
      referralCount: existing.referralCount,
      totalSignups,
      alreadyOnWaitlist: true,
    };
  }

  const created = await prisma.$transaction(async (tx) => {
    const joinPosition = await tx.waitlistEntry.count();
    const referralCode = await generateUniqueWaitlistCode(tx);

    let validReferrerCode: string | null = null;
    if (cleanReferralCode) {
      const referrer = await tx.waitlistEntry.findUnique({
        where: { referralCode: cleanReferralCode },
        select: { id: true, email: true },
      });
      if (referrer && referrer.email !== email) {
        validReferrerCode = cleanReferralCode;
      }
    }

    const row = await tx.waitlistEntry.create({
      data: {
        email,
        referralCode,
        referredByCode: validReferrerCode,
        joinPosition,
        ipHash: input.ip ? hashIp(input.ip) : null,
        userAgent: input.userAgent ?? null,
      },
    });

    if (validReferrerCode) {
      await tx.waitlistEntry.update({
        where: { referralCode: validReferrerCode },
        data: {
          referralCount: { increment: 1 },
          positionBumps: { increment: WAITLIST_BUMP_AMOUNT },
        },
      });
    }

    return row;
  });

  const totalSignups = await prisma.waitlistEntry.count();
  const position = computeDisplayedPosition(created.joinPosition, created.positionBumps);
  const referralUrl = buildReferralUrl(created.referralCode);

  try {
    await syncEntryToResend(created.id, { position, referralUrl, totalSignups });
  } catch (err) {
    console.warn('[waitlist] resend sync failed (deferred)', {
      err: err instanceof Error ? err.message : err,
      email,
      entryId: created.id,
    });
  }

  return {
    position,
    joinPosition: created.joinPosition,
    referralCode: created.referralCode,
    referralUrl,
    referralCount: created.referralCount,
    totalSignups,
    alreadyOnWaitlist: false,
  };
}

export async function syncEntryToResend(
  entryId: string,
  ctx: { position: number; referralUrl: string; totalSignups: number },
): Promise<void> {
  const driver = getResendDriver();
  const entry = await prisma.waitlistEntry.findUnique({ where: { id: entryId } });
  if (!entry) return;
  if (entry.syncedToResend) return;

  const audienceId = process.env.RESEND_AUDIENCE_ID;
  if (audienceId) {
    await driver.addContact({ email: entry.email, audienceId });
  } else if (driver.live) {
    console.warn('[waitlist] RESEND_AUDIENCE_ID missing — contact will not be added to audience', {
      entryId,
    });
  }

  const { html, text, subject } = await renderWaitlistWelcomeEmail({
    position: ctx.position,
    referralUrl: ctx.referralUrl,
    totalSignups: ctx.totalSignups,
  });
  const fromEmail = process.env.WAITLIST_FROM_EMAIL ?? 'Stock Wars <hi@stockwars.app>';
  await driver.sendEmail({
    from: fromEmail,
    to: entry.email,
    subject,
    html,
    text,
  });

  await prisma.waitlistEntry.update({
    where: { id: entryId },
    data: { syncedToResend: true },
  });
}

export type WaitlistStatusResult = {
  position: number;
  joinPosition: number;
  referralCode: string;
  referralUrl: string;
  referralCount: number;
  totalSignups: number;
};

export async function getWaitlistStatus(code: string): Promise<WaitlistStatusResult | null> {
  const cleaned = code.trim().toLowerCase();
  if (!isValidWaitlistCode(cleaned)) return null;
  const entry = await prisma.waitlistEntry.findUnique({ where: { referralCode: cleaned } });
  if (!entry) return null;
  const totalSignups = await prisma.waitlistEntry.count();
  return {
    position: computeDisplayedPosition(entry.joinPosition, entry.positionBumps),
    joinPosition: entry.joinPosition,
    referralCode: entry.referralCode,
    referralUrl: buildReferralUrl(entry.referralCode),
    referralCount: entry.referralCount,
    totalSignups,
  };
}

export async function resendWelcomeForEmail(
  email: string,
): Promise<{ ok: true } | { error: 'not_found' }> {
  const cleaned = email.trim().toLowerCase();
  const entry = await prisma.waitlistEntry.findUnique({ where: { email: cleaned } });
  if (!entry) return { error: 'not_found' };
  const totalSignups = await prisma.waitlistEntry.count();
  const position = computeDisplayedPosition(entry.joinPosition, entry.positionBumps);
  const referralUrl = buildReferralUrl(entry.referralCode);

  const driver = getResendDriver();
  const { html, text, subject } = await renderWaitlistWelcomeEmail({
    position,
    referralUrl,
    totalSignups,
  });
  const fromEmail = process.env.WAITLIST_FROM_EMAIL ?? 'Stock Wars <hi@stockwars.app>';
  await driver.sendEmail({
    from: fromEmail,
    to: entry.email,
    subject,
    html,
    text,
  });
  return { ok: true };
}

/**
 * Run by Vercel Cron once a minute. Picks up rows whose Resend
 * sync failed during signup hot path and re-tries them. Idempotent
 * via `syncedToResend`.
 */
export async function runWaitlistResendRetry(): Promise<{ processed: number; failed: number }> {
  const BATCH_SIZE = 25;
  const stuck = await prisma.waitlistEntry.findMany({
    where: { syncedToResend: false },
    orderBy: { createdAt: 'asc' },
    take: BATCH_SIZE,
  });
  if (stuck.length === 0) return { processed: 0, failed: 0 };

  const totalSignups = await prisma.waitlistEntry.count();
  const base = (process.env.APP_URL ?? 'http://localhost:3000').replace(/\/$/, '');
  let failed = 0;

  for (const entry of stuck) {
    const referralUrl = `${base}/w/${entry.referralCode}`;
    const position = computeDisplayedPosition(entry.joinPosition, entry.positionBumps);
    try {
      await syncEntryToResend(entry.id, { position, referralUrl, totalSignups });
    } catch (err) {
      failed += 1;
      console.warn('[waitlist-retry] still failing — leaving for next tick', {
        err: err instanceof Error ? err.message : err,
        email: entry.email,
        entryId: entry.id,
      });
    }
  }
  return { processed: stuck.length, failed };
}
