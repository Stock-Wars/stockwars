import { Body, Container, Hr, Html, Link, Preview, Text } from '@react-email/components';
import type { ReactNode } from 'react';

/**
 * Shared chrome for Phase 7 transactional emails. Inlined hex values
 * (no design-tokens import) — email clients don't load JS, styles
 * ship as literal strings.
 *
 * The footer is mandatory: CAN-SPAM requires a valid physical mailing
 * address + an opt-out link on every commercial email. The mailing
 * address is a placeholder until the LLC is filed; the unsub link
 * routes to the in-app email-preferences page.
 */

export const EMAIL_COLORS = {
  midnight: '#0A0E1A',
  surface: '#131829',
  surfaceElev: '#1C2238',
  border: '#252B42',
  textPrimary: '#F2F4FF',
  textSecondary: '#8B92B0',
  lime: '#C4FF00',
  success: '#34D399',
  danger: '#F87171',
  gold: '#FBBF24',
} as const;

// Stock Wars LLC address (placeholder — replace once filed). The
// CAN-SPAM rules require a valid physical address; using a real one
// once we have it is the only acceptable end state. PO box is fine
// per the FTC.
export const STOCKWARS_MAILING_ADDRESS = 'Stock Wars · PO Box pending · Replace once LLC filed';

export type EmailShellProps = {
  preview: string;
  unsubscribeUrl: string;
  children: ReactNode;
};

export function EmailShell({ preview, unsubscribeUrl, children }: EmailShellProps) {
  return (
    <Html>
      <Preview>{preview}</Preview>
      <Body
        style={{
          backgroundColor: EMAIL_COLORS.midnight,
          color: EMAIL_COLORS.textPrimary,
          fontFamily: 'Inter, system-ui, -apple-system, sans-serif',
          margin: 0,
          padding: 0,
        }}
      >
        <Container
          style={{
            maxWidth: 560,
            margin: '0 auto',
            padding: '32px 24px',
          }}
        >
          <Text
            style={{
              color: EMAIL_COLORS.lime,
              fontFamily: 'Space Grotesk, Inter, sans-serif',
              fontWeight: 700,
              fontSize: 22,
              letterSpacing: '-0.02em',
              margin: '0 0 32px',
            }}
          >
            Stock Wars
          </Text>

          {children}

          <Hr style={{ borderColor: EMAIL_COLORS.border, margin: '32px 0' }} />

          <Text
            style={{
              fontSize: 12,
              color: EMAIL_COLORS.textSecondary,
              lineHeight: 1.6,
              margin: '0 0 8px',
            }}
          >
            Stock Wars is a play-money game. No real currency, no gambling. 13+.
          </Text>
          <Text
            style={{
              fontSize: 12,
              color: EMAIL_COLORS.textSecondary,
              lineHeight: 1.6,
              margin: '0 0 8px',
            }}
          >
            {STOCKWARS_MAILING_ADDRESS}
          </Text>
          <Text
            style={{
              fontSize: 12,
              color: EMAIL_COLORS.textSecondary,
              lineHeight: 1.6,
              margin: '0',
            }}
          >
            <Link href={unsubscribeUrl} style={{ color: EMAIL_COLORS.textSecondary }}>
              Manage email preferences
            </Link>
            {' · support@stockwars.app'}
          </Text>
        </Container>
      </Body>
    </Html>
  );
}

/**
 * Format cents (USD) as `$X.XX`. Local helper because the api package
 * doesn't pull in api-client; emails only need the simple form.
 */
export function formatUsdCents(cents: number): string {
  const negative = cents < 0;
  const abs = Math.abs(cents);
  const whole = Math.floor(abs / 100);
  const fract = abs % 100;
  const wholeStr = whole.toLocaleString('en-US');
  return `${negative ? '-' : ''}$${wholeStr}.${fract.toString().padStart(2, '0')}`;
}

/**
 * Format BigInt cents (in-game cash) as `$X,XXX.XX`. Mirrors the
 * client-side `formatDollars` used everywhere in the UI so the
 * email's grant amount reads identical to what the user will see
 * on their balance.
 */
export function formatGameCashCents(cents: bigint): string {
  const negative = cents < 0n;
  const abs = negative ? -cents : cents;
  const whole = abs / 100n;
  const fract = abs % 100n;
  const wholeStr = whole.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return `${negative ? '-' : ''}$${wholeStr}.${fract.toString().padStart(2, '0')}`;
}
