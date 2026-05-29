import type { FastifyBaseLogger } from 'fastify';
import { env } from '../config.js';
import { type PaymentFailedProps, renderPaymentFailedEmail } from '../emails/payment-failed.js';
import {
  type PurchaseReceiptProps,
  renderPurchaseReceiptEmail,
} from '../emails/purchase-receipt.js';
import {
  type RefundConfirmationProps,
  renderRefundConfirmationEmail,
} from '../emails/refund-confirmation.js';
import {
  type SubscriptionReceiptProps,
  renderSubscriptionReceiptEmail,
} from '../emails/subscription-receipt.js';
import { prisma } from '../lib/prisma.js';
import { getResendDriver } from '../lib/resend.js';

/**
 * Phase 7: thin wrappers around the four billing email templates.
 *
 * Each function takes a userId, looks up the email + username, renders
 * the template, sends through the existing Resend driver. Failures are
 * logged + swallowed — the webhook side-effects already committed by
 * the time we get here, and refusing to ack the webhook because the
 * email pipeline is down would re-trigger the side-effects.
 */

function buildBaseUrl(): string {
  return env.APP_URL.replace(/\/$/, '');
}

function unsubscribeUrl(): string {
  return `${buildBaseUrl()}/settings/notifications`;
}

function billingUrl(): string {
  return `${buildBaseUrl()}/settings/billing`;
}

async function loadRecipient(userId: string): Promise<{ email: string; username: string } | null> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { email: true, username: true },
  });
  if (!user || !user.email) return null;
  return { email: user.email, username: user.username };
}

export async function sendPurchaseReceiptEmail(
  userId: string,
  props: Omit<PurchaseReceiptProps, 'username' | 'unsubscribeUrl'>,
  log: FastifyBaseLogger,
): Promise<void> {
  const recipient = await loadRecipient(userId);
  if (!recipient) return;
  const driver = getResendDriver(log);
  try {
    const { html, text, subject } = await renderPurchaseReceiptEmail({
      ...props,
      username: recipient.username,
      unsubscribeUrl: unsubscribeUrl(),
    });
    await driver.sendEmail({
      from: env.WAITLIST_FROM_EMAIL,
      to: recipient.email,
      subject,
      html,
      text,
    });
  } catch (err) {
    log.warn({ err, userId }, '[billing-emails] purchase receipt send failed');
  }
}

export async function sendSubscriptionReceiptEmail(
  userId: string,
  props: Omit<SubscriptionReceiptProps, 'username' | 'unsubscribeUrl'>,
  log: FastifyBaseLogger,
): Promise<void> {
  const recipient = await loadRecipient(userId);
  if (!recipient) return;
  const driver = getResendDriver(log);
  try {
    const { html, text, subject } = await renderSubscriptionReceiptEmail({
      ...props,
      username: recipient.username,
      unsubscribeUrl: unsubscribeUrl(),
    });
    await driver.sendEmail({
      from: env.WAITLIST_FROM_EMAIL,
      to: recipient.email,
      subject,
      html,
      text,
    });
  } catch (err) {
    log.warn({ err, userId }, '[billing-emails] subscription receipt send failed');
  }
}

export async function sendPaymentFailedEmail(
  userId: string,
  props: Omit<PaymentFailedProps, 'username' | 'unsubscribeUrl' | 'billingUrl'>,
  log: FastifyBaseLogger,
): Promise<void> {
  const recipient = await loadRecipient(userId);
  if (!recipient) return;
  const driver = getResendDriver(log);
  try {
    const { html, text, subject } = await renderPaymentFailedEmail({
      ...props,
      username: recipient.username,
      billingUrl: billingUrl(),
      unsubscribeUrl: unsubscribeUrl(),
    });
    await driver.sendEmail({
      from: env.WAITLIST_FROM_EMAIL,
      to: recipient.email,
      subject,
      html,
      text,
    });
  } catch (err) {
    log.warn({ err, userId }, '[billing-emails] payment-failed send failed');
  }
}

export async function sendRefundConfirmationEmail(
  userId: string,
  props: Omit<RefundConfirmationProps, 'username' | 'unsubscribeUrl'>,
  log: FastifyBaseLogger,
): Promise<void> {
  const recipient = await loadRecipient(userId);
  if (!recipient) return;
  const driver = getResendDriver(log);
  try {
    const { html, text, subject } = await renderRefundConfirmationEmail({
      ...props,
      username: recipient.username,
      unsubscribeUrl: unsubscribeUrl(),
    });
    await driver.sendEmail({
      from: env.WAITLIST_FROM_EMAIL,
      to: recipient.email,
      subject,
      html,
      text,
    });
  } catch (err) {
    log.warn({ err, userId }, '[billing-emails] refund confirmation send failed');
  }
}
