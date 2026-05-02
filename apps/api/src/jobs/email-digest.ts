import type { FastifyBaseLogger } from 'fastify';
import { env } from '../config.js';
import { prisma } from '../lib/prisma.js';

const DIGEST_INTERVAL_MS = 60 * 60 * 1000; // hourly tick; sender gates on 9am UTC
const DAILY_SEND_HOUR_UTC = 9;
const PER_USER_NOTIF_CAP = 50;

/**
 * Daily email digest scaffold. Production wiring (Resend SDK + verified
 * domain + signed unsubscribe links) is deferred — this loop fires the
 * collection logic and stubs the actual send by logging the payload in
 * development. In NODE_ENV=production the loop is also off until the
 * Resend pipeline lands.
 *
 * TODO(phase-3.3-followup): plug Resend.send + the React Email template,
 * verify CAN-SPAM footer (mailing address), and add the signed
 * unsubscribe-token endpoint.
 * TODO: move scheduling to BullMQ at scale.
 */
export function scheduleEmailDigest(log: FastifyBaseLogger): NodeJS.Timeout | null {
  if (env.NODE_ENV === 'production') {
    log.info('[email-digest] production path not yet wired; skipping scheduler');
    return null;
  }
  log.info('[email-digest] dev scheduler armed (hourly tick, send gate at 9am UTC)');
  return setInterval(() => {
    runOnce(log).catch((err) => log.error({ err }, '[email-digest] tick failed'));
  }, DIGEST_INTERVAL_MS);
}

async function runOnce(log: FastifyBaseLogger): Promise<void> {
  const now = new Date();
  if (now.getUTCHours() !== DAILY_SEND_HOUR_UTC) return;
  const recipients = await prisma.user.findMany({
    where: {
      emailDigestEnabled: true,
      email: { not: null },
      isDeleted: false,
      isBanned: false,
      notifications: { some: { readAt: null, emailedAt: null } },
    },
    select: { id: true, email: true, username: true },
  });
  log.info({ recipients: recipients.length }, '[email-digest] candidates');

  for (const user of recipients) {
    const notifications = await prisma.notification.findMany({
      where: { userId: user.id, readAt: null, emailedAt: null },
      orderBy: { createdAt: 'desc' },
      take: PER_USER_NOTIF_CAP,
    });
    if (notifications.length === 0) continue;

    // Stubbed send: in dev we log the payload shape so the cron's
    // collection logic is verifiable without burning Resend quota.
    log.info(
      {
        to: user.email,
        username: user.username,
        unread: notifications.length,
        sample: notifications[0],
      },
      '[email-digest] would send',
    );

    await prisma.notification.updateMany({
      where: { id: { in: notifications.map((n) => n.id) } },
      data: { emailedAt: new Date() },
    });
  }
}
