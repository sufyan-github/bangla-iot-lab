import type { Db } from './db/client';
import { devMail } from './db/schema';

/**
 * Email the lab sends: account verification, a guardian's approval, password
 * resets. On Cloudflare's free plan its own email service sends only to
 * verified addresses, so mail goes through an outside service (D-146); until
 * one is set up, "local" keeps messages in the database's dev mailbox.
 */
export interface MailMessage {
  to: string;
  subject: string;
  /** Plain text, Bangla first, then English. */
  text: string;
  /** The designed version (D-149), sent beside the plain text. */
  html?: string;
}

export interface Mailer {
  send(message: MailMessage): Promise<void>;
}

/** Keeps messages in the dev_mail table, for development and tests. */
export class LocalMailbox implements Mailer {
  constructor(private readonly db: Db) {}
  async send(message: MailMessage): Promise<void> {
    await this.db.insert(devMail).values({ ...message, to: message.to.toLowerCase() });
  }
}

/** Sends through Resend's HTTP API (a key in the RESEND_API_KEY secret). */
export class ResendMailer implements Mailer {
  constructor(
    private readonly apiKey: string,
    private readonly from: string,
    // Called through a wrapper: Workers refuse `fetch` called with another `this`.
    private readonly fetcher: typeof fetch = (input, init) => fetch(input, init),
  ) {}
  async send(message: MailMessage): Promise<void> {
    const response = await this.fetcher('https://api.resend.com/emails', {
      method: 'POST',
      headers: { authorization: `Bearer ${this.apiKey}`, 'content-type': 'application/json' },
      body: JSON.stringify({
        from: this.from,
        to: [message.to],
        subject: message.subject,
        text: message.text,
        ...(message.html ? { html: message.html } : {}),
      }),
    });
    if (!response.ok) throw new Error(`email service refused the message (${response.status})`);
  }
}
