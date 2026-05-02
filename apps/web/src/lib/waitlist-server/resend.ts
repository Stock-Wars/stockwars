import { Resend } from 'resend';

/**
 * Thin wrapper over the Resend SDK with a dev-log fallback so the
 * waitlist signup path still succeeds when RESEND_API_KEY is missing
 * locally. Production must set the key.
 *
 * Vercel routes are stateless serverless functions so there's no
 * test-injection seam here — tests, when added, swap the module via
 * vitest's mock helpers instead.
 */

export type ResendContactInput = {
  email: string;
  audienceId: string;
};

export type ResendEmailInput = {
  from: string;
  to: string;
  subject: string;
  html: string;
  text?: string;
};

export type ResendDriver = {
  addContact(input: ResendContactInput): Promise<void>;
  sendEmail(input: ResendEmailInput): Promise<void>;
  /** True iff the driver actually transmits — used by the retry job
   *  to decide whether retrying is worthwhile. */
  readonly live: boolean;
};

function makeLiveDriver(apiKey: string): ResendDriver {
  const client = new Resend(apiKey);
  return {
    live: true,
    async addContact({ email, audienceId }) {
      const { error } = await client.contacts.create({
        email,
        audienceId,
        unsubscribed: false,
      });
      if (error) throw new Error(`resend.contacts.create: ${error.name}: ${error.message}`);
    },
    async sendEmail({ from, to, subject, html, text }) {
      const { error } = await client.emails.send({ from, to, subject, html, text });
      if (error) throw new Error(`resend.emails.send: ${error.name}: ${error.message}`);
    },
  };
}

function makeDevLogDriver(): ResendDriver {
  return {
    live: false,
    async addContact(input) {
      console.info('[resend] would addContact (dev)', input);
    },
    async sendEmail({ from, to, subject }) {
      console.info('[resend] would sendEmail (dev)', { from, to, subject });
    },
  };
}

export function getResendDriver(): ResendDriver {
  const key = process.env.RESEND_API_KEY;
  if (key) return makeLiveDriver(key);
  if (process.env.NODE_ENV === 'production') {
    console.warn('[resend] RESEND_API_KEY missing in production — emails will not be sent');
  }
  return makeDevLogDriver();
}
