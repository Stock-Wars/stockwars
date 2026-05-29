import { Heading, Section, Text } from '@react-email/components';
import { render } from '@react-email/render';
import { EMAIL_COLORS, EmailShell } from './_shared.js';

/**
 * Payment-failed email. Sent on `invoice.payment_failed` — Stripe will
 * retry per the dunning schedule, but we want the user to update their
 * card before the retry window closes (otherwise Stripe will eventually
 * cancel the sub).
 *
 * Cannot be silenced — even users who opted out of marketing get this,
 * because it's a transactional notification about a service-affecting
 * event. CAN-SPAM allows transactional emails to bypass the unsub list,
 * but we still ship the unsubscribe link for symmetry.
 */

export type PaymentFailedProps = {
  username: string;
  billingUrl: string;
  unsubscribeUrl: string;
};

export function PaymentFailedEmail({ username, billingUrl, unsubscribeUrl }: PaymentFailedProps) {
  return (
    <EmailShell
      preview="Your VIP payment failed — update your card to keep VIP active"
      unsubscribeUrl={unsubscribeUrl}
    >
      <Heading
        as="h1"
        style={{
          fontFamily: 'Space Grotesk, Inter, sans-serif',
          fontSize: 32,
          lineHeight: 1.15,
          fontWeight: 700,
          margin: '0 0 8px',
          color: EMAIL_COLORS.danger,
        }}
      >
        VIP payment failed.
      </Heading>
      <Text style={{ fontSize: 14, color: EMAIL_COLORS.textSecondary, margin: '0 0 32px' }}>
        {`Hey @${username} — Stripe couldn't charge your card on the last try.`}
      </Text>

      <Section
        style={{
          backgroundColor: EMAIL_COLORS.surface,
          border: `1px solid ${EMAIL_COLORS.border}`,
          borderRadius: 12,
          padding: '20px',
          margin: '0 0 24px',
        }}
      >
        <Text style={{ fontSize: 14, color: EMAIL_COLORS.textPrimary, margin: '0 0 12px' }}>
          We'll keep retrying for the next few days. If we still can't charge after that, your VIP
          will switch off and you'll keep your stocks but lose the perks (1% fees, custom branding,
          etc.).
        </Text>
        <Text
          style={{
            fontFamily: 'JetBrains Mono, Menlo, monospace',
            fontSize: 14,
            fontWeight: 500,
            color: EMAIL_COLORS.lime,
            margin: 0,
            wordBreak: 'break-all',
          }}
        >
          {billingUrl}
        </Text>
      </Section>

      <Text style={{ fontSize: 14, color: EMAIL_COLORS.textPrimary, margin: '0 0 24px' }}>
        Tap the link above to update your card.
      </Text>
    </EmailShell>
  );
}

export async function renderPaymentFailedEmail(
  props: PaymentFailedProps,
): Promise<{ html: string; text: string; subject: string }> {
  const subject = 'Your Stock Wars VIP payment failed';
  const [html, text] = await Promise.all([
    render(<PaymentFailedEmail {...props} />),
    render(<PaymentFailedEmail {...props} />, { plainText: true }),
  ]);
  return { html, text, subject };
}
