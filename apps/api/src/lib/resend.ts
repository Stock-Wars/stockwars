import type { FastifyBaseLogger } from 'fastify';
import { Resend } from 'resend';
import { env } from '../config.js';

/**
 * Thin wrapper over the Resend SDK that:
 *   - lazy-instantiates so importing the module doesn't crash when
 *     RESEND_API_KEY is missing in dev / scaffold environments,
 *   - swaps in a no-op logger fallback so the waitlist signup path
 *     still succeeds with the email payload visible in logs,
 *   - is replaceable by tests via setResendClientForTesting().
 *
 * Production must set RESEND_API_KEY (and verify the sender domain
 * in the Resend dashboard); the routes refuse to actually send when
 * the key is absent.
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

let injected: ResendDriver | null = null;

export function setResendDriverForTesting(driver: ResendDriver | null): void {
  injected = driver;
}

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

function makeDevLogDriver(log: FastifyBaseLogger): ResendDriver {
  return {
    live: false,
    async addContact(input) {
      log.info({ resend: input }, '[resend] would addContact (dev)');
    },
    async sendEmail({ from, to, subject }) {
      log.info({ resend: { from, to, subject } }, '[resend] would sendEmail (dev)');
    },
  };
}

export function getResendDriver(log: FastifyBaseLogger): ResendDriver {
  if (injected) return injected;
  if (env.RESEND_API_KEY) return makeLiveDriver(env.RESEND_API_KEY);
  if (env.NODE_ENV === 'production') {
    // Don't crash boot — just refuse to send. Routes treat this as
    // "Resend down": signup proceeds, retry job catches up later.
    log.warn('[resend] RESEND_API_KEY missing in production — emails will not be sent');
  }
  return makeDevLogDriver(log);
}
