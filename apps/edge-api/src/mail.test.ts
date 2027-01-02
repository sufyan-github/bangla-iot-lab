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

describe('the designed emails (D-149)', () => {
  it('come as HTML and plain text, with names made safe in the HTML', async () => {
    const { accountEmails } = await import('./emails');
    const mail = accountEmails('https://lab.example').verify(
      'a@example.com',
      '<script>alert(1)</script> রহিম',
      'TOKEN123',
    );
    expect(mail.text).toContain('https://lab.example/account/verify#TOKEN123');
    expect(mail.html).toContain('href="https://lab.example/account/verify#TOKEN123"');
    expect(mail.html).toContain('&lt;script&gt;alert(1)&lt;/script&gt; রহিম');
    expect(mail.html).not.toContain('<script>');
    expect(mail.html).toContain('অ্যাকাউন্ট চালু করো');
  });

  it('give every kind of email a design', async () => {
    const { accountEmails } = await import('./emails');
    const emails = accountEmails('https://lab.example');
    for (const mail of [
      emails.alreadyHave('a@example.com'),
      emails.approve('g@example.com', 'তুহিন', 'tuhin.07', 'T'),
      emails.reset('a@example.com', 'Rahim', 'T', false),
      emails.reset('g@example.com', 'তুহিন', 'T', true),
      emails.close('g@example.com', 'তুহিন', 'tuhin.07', 'T'),
      emails.schoolAsked(
        'o@example.com',
        { name: 'School', district: null },
        { name: 'Rina', email: 'r@example.com' },
        null,
      ),
      emails.schoolApproved('r@example.com', 'Rina', 'School'),
    ]) {
      expect(mail.html).toMatch(/^<!doctype html>/);
      expect(mail.text.length).toBeGreaterThan(40);
    }
  });

  it('keep a school’s typed name harmless, in the design and in the subject', async () => {
    const { accountEmails } = await import('./emails');
    const emails = accountEmails('https://lab.example');
    const name = '<img src=x onerror=alert(1)>\r\nBcc: everyone@example.com';
    const asked = emails.schoolAsked(
      'o@example.com',
      { name, district: '<b>' },
      { name: '<i>Rina', email: 'r@example.com' },
      'https://office.example',
    );
    const approved = emails.schoolApproved('r@example.com', '<i>Rina', name);
    for (const mail of [asked, approved]) {
      expect(mail.html).not.toMatch(/<img|<i>|<b>/);
      expect(mail.subject).not.toMatch(/[\r\n]/);
    }
    expect(asked.html).toContain('href="https://office.example"');
    expect(asked.html).toContain('r@example.com');
    expect(approved.html).toContain('href="https://lab.example/account"');
  });
});
