import { createHash } from 'node:crypto';
import type { FastifyBaseLogger } from 'fastify';
import { env } from '../config.js';
import { renderWaitlistWelcomeEmail } from '../emails/waitlist-welcome.js';
import { trackEvent } from '../lib/analytics.js';
import { prisma } from '../lib/prisma.js';
import { getResendDriver } from '../lib/resend.js';
import { generateUniqueWaitlistCode, isValidWaitlistCode } from '../lib/waitlist-codes.js';

/**
 * How many positions a successful referral pulls the referrer up
 * the displayed line. Bumps don't move other rows — the position
 * is psychological, not a real queue, so collisions on the displayed
 * number are fine.
 */
export const WAITLIST_BUMP_AMOUNT = 10;

/**
 * Compute the displayed waitlist position from the persisted
 * 0-indexed joinPosition + cumulative positionBumps. Floor at 1
 * because nobody should ever see "#0" — that's the kind of detail
 * that makes the page feel buggy. With heavy referrals a user can
 * blow past their honest position; that's the point.
 */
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
  /** True iff the email already had a row — the response is the
   *  caller's existing entry, no new welcome email was queued. */
  alreadyOnWaitlist: boolean;
};

function buildReferralUrl(code: string): string {
  // Use APP_URL (set per-environment) so dev returns a localhost
  // link and prod returns stockwars.app. Trailing slash is stripped
  // so we don't render `http://localhost:3000//w/abc`.
  const base = env.APP_URL.replace(/\/$/, '');
  return `${base}/w/${code}`;
}

function hashIp(ip: string): string {
  return createHash('sha256').update(`${ip}${env.WAITLIST_IP_SALT}`).digest('hex');
}

/**
 * Idempotent signup. New email → new row + welcome email; existing
 * email → returns the same code so a returning user can recover
 * their link without spamming the audience.
 *
 * Resend failures are logged and silenced: the row is persisted
 * with syncedToResend=false and the retry job picks it up. Refusing
 * the signup because the email pipeline is down is a worse outcome
 * than a delayed send.
 */
export async function signupForWaitlist(
  input: WaitlistSignupInput,
  log: FastifyBaseLogger,
): Promise<WaitlistSignupResult> {
  const email = input.email.trim().toLowerCase();
  const cleanReferralCode =
    input.referredByCode && isValidWaitlistCode(input.referredByCode.trim().toLowerCase())
      ? input.referredByCode.trim().toLowerCase()
      : null;

  // 1. Idempotent path: re-signups should resolve to the same row.
  //    Done outside the transaction so we don't hold a row lock just
  //    to read.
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

  // 2. Fresh signup. Inside one transaction:
  //    - take the current row count as joinPosition,
  //    - mint a unique referralCode,
  //    - insert the row,
  //    - if a valid referredByCode points at a different row, bump
  //      that referrer's positionBumps + referralCount.
  //    Email uniqueness is enforced at the DB level — a concurrent
  //    second signup for the same email will hit P2002 and we fall
  //    back to the idempotent read above.
  const created = await prisma.$transaction(async (tx) => {
    const joinPosition = await tx.waitlistEntry.count();
    const referralCode = await generateUniqueWaitlistCode(tx);

    // Don't credit a self-referral: if the referredByCode points
    // at a row whose email matches this signup, drop it. (A logged-
    // out user can't realistically self-refer with the same email
    // since the email field uniqueness blocks the second insert,
    // but the check is cheap and covers the edge.)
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

  // 3. Resend integration. Both calls have to succeed for the row
  //    to flip syncedToResend=true. Failure paths log and bail; the
  //    retry job handles the rest.
  try {
    await syncEntryToResend(created.id, { position, referralUrl, totalSignups }, log);
  } catch (err) {
    log.warn({ err, email, entryId: created.id }, '[waitlist] resend sync failed (deferred)');
  }

  // Pre-auth analytics event: no User row yet, so distinct_id uses an
  // `anon-` prefix tied to the waitlist row id. When the same email
  // later signs up and we call `posthog.identify(user.id, …)`, the
  // browser-side merge folds these earlier events under the new
  // identity automatically.
  trackEvent({
    userId: `anon-${created.id}`,
    event: 'waitlist_signup_submitted',
    properties: {
      referred_by_code: cleanReferralCode,
      position,
      had_referrer: cleanReferralCode !== null,
    },
  });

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

/**
 * Add the contact to the audience, send the welcome email, mark
 * the row synced — atomic at the conceptual level (only flip
 * `syncedToResend` if both Resend calls succeed). Idempotent:
 * called from the signup path AND the retry job.
 */
export async function syncEntryToResend(
  entryId: string,
  ctx: { position: number; referralUrl: string; totalSignups: number },
  log: FastifyBaseLogger,
): Promise<void> {
  const driver = getResendDriver(log);
  const entry = await prisma.waitlistEntry.findUnique({ where: { id: entryId } });
  if (!entry) return;
  if (entry.syncedToResend) return;

  const audienceId = env.RESEND_AUDIENCE_ID;
  if (audienceId) {
    await driver.addContact({ email: entry.email, audienceId });
  } else if (driver.live) {
    log.warn(
      { entryId },
      '[waitlist] RESEND_AUDIENCE_ID missing — contact will not be added to audience',
    );
  }

  const { html, text, subject } = await renderWaitlistWelcomeEmail({
    position: ctx.position,
    referralUrl: ctx.referralUrl,
    totalSignups: ctx.totalSignups,
  });
  await driver.sendEmail({
    from: env.WAITLIST_FROM_EMAIL,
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
  log: FastifyBaseLogger,
): Promise<{ ok: true } | { error: 'not_found' }> {
  const cleaned = email.trim().toLowerCase();
  const entry = await prisma.waitlistEntry.findUnique({ where: { email: cleaned } });
  if (!entry) return { error: 'not_found' };
  const totalSignups = await prisma.waitlistEntry.count();
  const position = computeDisplayedPosition(entry.joinPosition, entry.positionBumps);
  const referralUrl = buildReferralUrl(entry.referralCode);

  // Bypass syncedToResend so a "resend my link" request always
  // re-sends the email even if the audience-add already happened.
  const driver = getResendDriver(log);
  const { html, text, subject } = await renderWaitlistWelcomeEmail({
    position,
    referralUrl,
    totalSignups,
  });
  await driver.sendEmail({
    from: env.WAITLIST_FROM_EMAIL,
    to: entry.email,
    subject,
    html,
    text,
  });
  return { ok: true };
}
