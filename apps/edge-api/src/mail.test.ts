import { describe, expect, it } from 'vitest';
import { ResendMailer } from './mail';

describe('sending through Resend', () => {
  it('calls the global fetch without borrowing it as a method', async () => {
    const original = globalThis.fetch;
    const seen: { url: string; body: unknown; self: unknown }[] = [];
    // A fetch that, like Workers', refuses to be called with any other `this`.
    globalThis.fetch = function (this: unknown, url: RequestInfo | URL, init?: RequestInit) {
      if (this !== undefined && this !== globalThis) throw new TypeError('Illegal invocation');
      seen.push({ url: String(url), body: JSON.parse(String(init?.body)), self: this });
      return Promise.resolve(new Response('{}', { status: 200 }));
    } as typeof fetch;
    try {
      await new ResendMailer('key', 'Lab <no-reply@example.com>').send({
        to: 'student@example.com',
        subject: 'Hello',
        text: 'Body',
      });
    } finally {
      globalThis.fetch = original;
    }
    expect(seen).toHaveLength(1);
    expect(seen[0]!.url).toBe('https://api.resend.com/emails');
    expect(seen[0]!.body).toMatchObject({ to: ['student@example.com'], subject: 'Hello' });
  });
});
