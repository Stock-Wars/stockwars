import {
  Body,
  Container,
  Head,
  Heading,
  Hr,
  Html,
  Link,
  Preview,
  Section,
  Tailwind,
  Text,
} from '@react-email/components';
import { render } from '@react-email/render';

/**
 * Waitlist welcome email. Inlined Tailwind via @react-email/components
 * so styles survive the Gmail / Apple Mail sanitizer. Copy stays in
 * Stock Wars voice — confident, direct, no marketing-deck words.
 *
 * The render helper produces an HTML string + plain-text fallback;
 * we hand both to the Resend send call so clients that fall back to
 * text/plain (older accessibility tooling, some Outlook configs) still
 * see the position number and referral link.
 */

export type WaitlistWelcomeProps = {
  position: number;
  referralUrl: string;
  totalSignups: number;
};

const COLORS = {
  // Inlined hex values rather than design-tokens imports — email
  // clients don't load JS, so the styles ship as literal strings.
  midnight: '#0A0E1A',
  surface: '#131829',
  surfaceElev: '#1C2238',
  border: '#252B42',
  textPrimary: '#F2F4FF',
  textSecondary: '#8B92B0',
  lime: '#C4FF00',
};

export function WaitlistWelcomeEmail({
  position,
  referralUrl,
  totalSignups,
}: WaitlistWelcomeProps) {
  const positionText = `#${position.toLocaleString('en-US')}`;
  return (
    <Html>
      <Head />
      <Preview>{`You're ${positionText} in line for Stock Wars`}</Preview>
      <Tailwind>
        <Body
          style={{
            backgroundColor: COLORS.midnight,
            color: COLORS.textPrimary,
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
                color: COLORS.lime,
                fontFamily: 'Space Grotesk, Inter, sans-serif',
                fontWeight: 700,
                fontSize: 22,
                letterSpacing: '-0.02em',
                margin: '0 0 32px',
              }}
            >
              Stock Wars
            </Text>

            <Heading
              as="h1"
              style={{
                fontFamily: 'Space Grotesk, Inter, sans-serif',
                fontSize: 36,
                lineHeight: 1.1,
                fontWeight: 700,
                margin: '0 0 8px',
                color: COLORS.textPrimary,
              }}
            >
              You're in. Here's your spot.
            </Heading>

            <Text
              style={{
                fontFamily: 'JetBrains Mono, Menlo, monospace',
                fontSize: 64,
                fontWeight: 700,
                color: COLORS.lime,
                margin: '24px 0 8px',
                letterSpacing: '-0.04em',
              }}
            >
              {positionText}
            </Text>
            <Text
              style={{
                fontSize: 14,
                color: COLORS.textSecondary,
                margin: '0 0 32px',
              }}
            >
              {`You and ${totalSignups.toLocaleString('en-US')} others want in.`}
            </Text>

            <Text
              style={{
                fontSize: 16,
                lineHeight: 1.55,
                color: COLORS.textPrimary,
                margin: '0 0 24px',
              }}
            >
              Stock Wars is a game where you trade stocks of literally anything — memes, friends,
              inside jokes. Create $LACROIX or $MONDAYS and watch them pump.
            </Text>

            <Hr style={{ borderColor: COLORS.border, margin: '32px 0' }} />

            <Heading
              as="h2"
              style={{
                fontFamily: 'Space Grotesk, Inter, sans-serif',
                fontSize: 20,
                fontWeight: 700,
                margin: '0 0 8px',
                color: COLORS.textPrimary,
              }}
            >
              Bump up the line.
            </Heading>
            <Text
              style={{
                fontSize: 14,
                color: COLORS.textSecondary,
                margin: '0 0 16px',
              }}
            >
              Each friend who joins moves you up 10 spots.
            </Text>

            <Section
              style={{
                backgroundColor: COLORS.surface,
                border: `1px solid ${COLORS.border}`,
                borderRadius: 12,
                padding: '20px',
                margin: '0 0 16px',
              }}
            >
              <Link
                href={referralUrl}
                style={{
                  fontFamily: 'JetBrains Mono, Menlo, monospace',
                  fontSize: 16,
                  fontWeight: 500,
                  color: COLORS.lime,
                  textDecoration: 'none',
                  wordBreak: 'break-all',
                }}
              >
                {referralUrl}
              </Link>
            </Section>

            <Text
              style={{
                fontSize: 13,
                color: COLORS.textSecondary,
                margin: '0 0 32px',
              }}
            >
              Tap-and-hold the link above to copy it on iOS, or right-click on desktop.
            </Text>

            <Hr style={{ borderColor: COLORS.border, margin: '32px 0' }} />

            <Text
              style={{
                fontSize: 12,
                color: COLORS.textSecondary,
                lineHeight: 1.6,
                margin: '0 0 8px',
              }}
            >
              Stock Wars is a play-money game. No real currency, no gambling. 13+.
            </Text>
            <Text
              style={{
                fontSize: 12,
                color: COLORS.textSecondary,
                lineHeight: 1.6,
                margin: '0 0 8px',
              }}
            >
              You're getting this email because you signed up for the Stock Wars waitlist at
              stockwars.app.
            </Text>
            <Text
              style={{
                fontSize: 12,
                color: COLORS.textSecondary,
                lineHeight: 1.6,
                margin: '0',
              }}
            >
              Stock Wars · support@stockwars.app
            </Text>
          </Container>
        </Body>
      </Tailwind>
    </Html>
  );
}

export async function renderWaitlistWelcomeEmail(props: WaitlistWelcomeProps): Promise<{
  html: string;
  text: string;
  subject: string;
}> {
  const subject = `You're #${props.position.toLocaleString('en-US')} in line for Stock Wars`;
  const [html, text] = await Promise.all([
    render(<WaitlistWelcomeEmail {...props} />),
    render(<WaitlistWelcomeEmail {...props} />, { plainText: true }),
  ]);
  return { html, text, subject };
}
