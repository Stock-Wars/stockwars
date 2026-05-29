import { Heading, Section, Text } from '@react-email/components';
import { render } from '@react-email/render';
import { EMAIL_COLORS, EmailShell, formatGameCashCents, formatUsdCents } from './_shared.js';

/**
 * Refund confirmation. Sent on `charge.refunded`. Explicit about the
 * negative-balance possibility because users who already spent the
 * cash will land below zero — better to set expectations here than
 * have them open the app to a surprising negative number.
 */

export type RefundConfirmationProps = {
  username: string;
  amountRefundedCents: number; // gross USD cents refunded
  cashReversedCents: bigint | null; // in-game cash reversed (null for sub refunds)
  isFullRefund: boolean;
  unsubscribeUrl: string;
};

export function RefundConfirmationEmail({
  username,
  amountRefundedCents,
  cashReversedCents,
  isFullRefund,
  unsubscribeUrl,
}: RefundConfirmationProps) {
  return (
    <EmailShell
      preview={`Refund processed: ${formatUsdCents(amountRefundedCents)}`}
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
        {isFullRefund ? 'Refund processed.' : 'Partial refund processed.'}
      </Heading>
      <Text style={{ fontSize: 14, color: EMAIL_COLORS.textSecondary, margin: '0 0 32px' }}>
        {`Hey @${username} — your refund is on the way. Card refunds usually settle in 5–10 business days.`}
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
            fontSize: 28,
            fontWeight: 700,
            color: EMAIL_COLORS.lime,
            margin: '0 0 4px',
          }}
        >
          {formatUsdCents(amountRefundedCents)}
        </Text>
        <Text style={{ fontSize: 13, color: EMAIL_COLORS.textSecondary, margin: 0 }}>
          Refunded to the card on file.
        </Text>
      </Section>

      {cashReversedCents !== null && cashReversedCents > 0n ? (
        <Section
          style={{
            backgroundColor: EMAIL_COLORS.surface,
            border: `1px solid ${EMAIL_COLORS.border}`,
            borderRadius: 12,
            padding: '20px',
            margin: '0 0 24px',
          }}
        >
          <Text style={{ fontSize: 14, color: EMAIL_COLORS.textPrimary, margin: '0 0 8px' }}>
            {`Game cash reversed: ${formatGameCashCents(cashReversedCents)}`}
          </Text>
          <Text style={{ fontSize: 13, color: EMAIL_COLORS.textSecondary, margin: 0 }}>
            If you already spent the cash on stocks, your balance will go negative. Sell those
            positions to get back to zero, or wait for new earnings to cover the gap. Your holdings
            are not affected.
          </Text>
        </Section>
      ) : null}

      <Text style={{ fontSize: 14, color: EMAIL_COLORS.textPrimary, margin: '0 0 24px' }}>
        Reply to this email if anything looks wrong.
      </Text>
    </EmailShell>
  );
}

export async function renderRefundConfirmationEmail(
  props: RefundConfirmationProps,
): Promise<{ html: string; text: string; subject: string }> {
  const subject = `Refund processed — ${formatUsdCents(props.amountRefundedCents)}`;
  const [html, text] = await Promise.all([
    render(<RefundConfirmationEmail {...props} />),
    render(<RefundConfirmationEmail {...props} />, { plainText: true }),
  ]);
  return { html, text, subject };
}
