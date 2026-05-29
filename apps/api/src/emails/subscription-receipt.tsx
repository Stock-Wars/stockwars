import { Heading, Section, Text } from '@react-email/components';
import { render } from '@react-email/render';
import { EMAIL_COLORS, EmailShell, formatUsdCents } from './_shared.js';

/**
 * Subscription receipt — used for both the first invoice and renewals.
 * `isRenewal` toggles the headline so renewals don't say "Welcome".
 */

export type SubscriptionReceiptProps = {
  username: string;
  amountCents: number;
  plan: 'VIP_MONTHLY' | 'VIP_YEARLY';
  currentPeriodEnd: string; // ISO
  isRenewal: boolean;
  receiptUrl: string | null;
  unsubscribeUrl: string;
};

function planLabel(plan: 'VIP_MONTHLY' | 'VIP_YEARLY'): string {
  return plan === 'VIP_YEARLY' ? 'VIP Yearly' : 'VIP Monthly';
}

export function SubscriptionReceiptEmail({
  username,
  amountCents,
  plan,
  currentPeriodEnd,
  isRenewal,
  receiptUrl,
  unsubscribeUrl,
}: SubscriptionReceiptProps) {
  const periodEndPretty = new Date(currentPeriodEnd).toLocaleDateString('en-US', {
    month: 'long',
    day: 'numeric',
    year: 'numeric',
  });
  return (
    <EmailShell
      preview={
        isRenewal
          ? `VIP renewed — paid through ${periodEndPretty}`
          : `Welcome to VIP — paid through ${periodEndPretty}`
      }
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
          color: EMAIL_COLORS.textPrimary,
        }}
      >
        {isRenewal ? 'VIP renewed.' : 'Welcome to VIP.'}
      </Heading>
      <Text style={{ fontSize: 14, color: EMAIL_COLORS.textSecondary, margin: '0 0 32px' }}>
        {`Hey @${username} — paid through ${periodEndPretty}.`}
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
        <Text
          style={{
            fontFamily: 'JetBrains Mono, Menlo, monospace',
            fontSize: 24,
            fontWeight: 700,
            color: EMAIL_COLORS.lime,
            margin: '0 0 4px',
          }}
        >
          {formatUsdCents(amountCents)}
        </Text>
        <Text style={{ fontSize: 13, color: EMAIL_COLORS.textSecondary, margin: 0 }}>
          {planLabel(plan)}
        </Text>
      </Section>

      {!isRenewal ? (
        <Text style={{ fontSize: 14, color: EMAIL_COLORS.textPrimary, margin: '0 0 24px' }}>
          You unlocked: 1% trade fees, 30 stock creations / month, custom username color + glow, the
          lime checkmark on stocks you create, and infinite username changes.{' '}
          {plan === 'VIP_YEARLY'
            ? 'Yearly counts as a full 365 days of VIP at checkout, so Silver, Gold, AND Platinum prestige badges all unlock right now.'
            : 'You also picked up the Silver prestige badge — stick around for Gold (90 days of VIP) and Platinum (365 days).'}
        </Text>
      ) : null}

      {receiptUrl ? (
        <Text style={{ fontSize: 13, color: EMAIL_COLORS.textSecondary, margin: '0 0 24px' }}>
          {`Stripe receipt: ${receiptUrl}`}
        </Text>
      ) : null}
    </EmailShell>
  );
}

export async function renderSubscriptionReceiptEmail(
  props: SubscriptionReceiptProps,
): Promise<{ html: string; text: string; subject: string }> {
  const subject = props.isRenewal
    ? `VIP renewed — ${formatUsdCents(props.amountCents)}`
    : `Welcome to VIP — ${formatUsdCents(props.amountCents)}`;
  const [html, text] = await Promise.all([
    render(<SubscriptionReceiptEmail {...props} />),
    render(<SubscriptionReceiptEmail {...props} />, { plainText: true }),
  ]);
  return { html, text, subject };
}
