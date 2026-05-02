/**
 * Pre-formatted share copy for the waitlist success card. Each
 * target gets its own variant — the platform shapes the voice
 * (Discord/iMessage are casual, Twitter has the eyes emoji because
 * that's how 17-year-olds actually post). Emoji is intentional in
 * outbound copy even though the rendered page itself stays clean.
 */

export type WaitlistShareTarget = 'twitter' | 'imessage' | 'discord' | 'copy' | 'native';

export function buildWaitlistShareMessage(
  target: WaitlistShareTarget,
  referralUrl: string,
): string {
  switch (target) {
    case 'twitter':
      return `i'm on the Stock Wars waitlist 👀 use my link to skip the line: ${referralUrl}`;
    case 'imessage':
      return `yo get on the Stock Wars waitlist with my link, i need to bump up: ${referralUrl}`;
    case 'discord':
      return `Stock Wars waitlist, use my link to skip ahead: ${referralUrl}`;
    case 'copy':
    case 'native':
      return `Stock Wars waitlist — skip the line with my link: ${referralUrl}`;
  }
}

export function buildTwitterIntentUrl(referralUrl: string): string {
  const text = buildWaitlistShareMessage('twitter', referralUrl);
  return `https://twitter.com/intent/tweet?text=${encodeURIComponent(text)}`;
}

export function buildImessageHref(referralUrl: string): string {
  const text = buildWaitlistShareMessage('imessage', referralUrl);
  return `sms:&body=${encodeURIComponent(text)}`;
}
