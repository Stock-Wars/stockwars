import { Heading, Section, Text } from '@react-email/components';
import { render } from '@react-email/render';
import { EMAIL_COLORS, EmailShell, formatGameCashCents, formatUsdCents } from './_shared.js';

/**
 * Purchase receipt email. Sent when `checkout.session.completed` fires
 * for a one-time currency pack. CAN-SPAM-compliant via EmailShell.
 */

export type PurchaseReceiptProps = {
  username: string;
  packLabel: string;
  amountCents: number; // gross USD cents charged
  cashGrantedCents: bigint; // in-game cash credited
  bonusPct: number;
  cosmeticGranted: string | null;
  receiptUrl: string | null;
  unsubscribeUrl: string;
};

export function PurchaseReceiptEmail({
  username,
  packLabel,
  amountCents,
  cashGrantedCents,
  bonusPct,
  cosmeticGranted,
  receiptUrl,
  unsubscribeUrl,
}: PurchaseReceiptProps) {
  return (
    <EmailShell
      preview={`Receipt: ${formatUsdCents(amountCents)} for ${packLabel}`}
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
        Cash incoming.
      </Heading>
      <Text style={{ fontSize: 14, color: EMAIL_COLORS.textSecondary, margin: '0 0 32px' }}>
        {`Hey @${username} — your ${packLabel} pack is on your account.`}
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
            fontSize: 32,
            fontWeight: 700,
            color: EMAIL_COLORS.lime,
            margin: '0 0 4px',
            letterSpacing: '-0.02em',
          }}
        >
          {formatGameCashCents(cashGrantedCents)}
        </Text>
        <Text style={{ fontSize: 13, color: EMAIL_COLORS.textSecondary, margin: '0 0 16px' }}>
          {bonusPct > 0
            ? `Includes a ${bonusPct}% bonus on top of base.`
            : 'Standard pack — no bonus.'}
        </Text>
        <Text style={{ fontSize: 13, color: EMAIL_COLORS.textSecondary, margin: 0 }}>
          {`Charged: ${formatUsdCents(amountCents)} USD`}
        </Text>
      </Section>

      {cosmeticGranted ? (
        <Text
          style={{
            fontSize: 14,
            color: EMAIL_COLORS.gold,
            margin: '0 0 24px',
          }}
        >
          {`Bonus cosmetic unlocked: ${cosmeticGranted.replace(/_/g, ' ')}.`}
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

export async function renderPurchaseReceiptEmail(
  props: PurchaseReceiptProps,
): Promise<{ html: string; text: string; subject: string }> {
  const subject = `Receipt: ${formatUsdCents(props.amountCents)} for ${props.packLabel}`;
  const [html, text] = await Promise.all([
    render(<PurchaseReceiptEmail {...props} />),
    render(<PurchaseReceiptEmail {...props} />, { plainText: true }),
  ]);
  return { html, text, subject };
}
