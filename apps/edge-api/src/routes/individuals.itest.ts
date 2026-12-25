import { prehashPassword } from '@banglalab/shared/password';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { database } from '../db/client';
import { users } from '../db/schema';
import { testServer } from '../test-env';

const ph = (password: string, identifier: string) => prehashPassword(password, identifier, 1000);

describe('accounts of one own, on D1 (D-096)', () => {
  let server: Awaited<ReturnType<typeof testServer>>;
  beforeAll(async () => {
    server = await testServer({ PASSWORD_ROUNDS: '10000' });
  });
  afterAll(() => server.dispose());

  /** The token in the newest email to an address. */
  async function linkTo(address: string) {
    const mail = await server.call('GET', `/v1/dev/mail?to=${encodeURIComponent(address)}`);
    const text: string = mail.body.messages.at(-1).text;
    return text.match(/#([A-Za-z0-9_-]{20,})/)![1]!;
  }

  it('lets an adult sign up, confirm by the emailed link and be signed in', async () => {
    const result = await server.call('POST', '/v1/auth/register', {
      email: 'Selim@example.com',
      password: await ph('a long enough password', 'selim@example.com'),
      displayName: 'Selim',
      adult: true,
    });
    expect(result.status).toBe(202);
    const token = await linkTo('selim@example.com');
    expect((await server.call('POST', '/v1/auth/email-link', { token })).body).toMatchObject({
      purpose: 'verify-email',
      displayName: 'Selim',
      signInName: null,
    });
    expect((await server.call('POST', '/v1/auth/verify-email', { token })).status).toBe(200);
    expect((await server.call('GET', '/v1/me')).body.user).toMatchObject({
      account: 'individual',
      plan: 'free',
    });
    // The link works once.
    expect((await server.call('POST', '/v1/auth/verify-email', { token })).status).toBe(404);
    await server.call('POST', '/v1/auth/sign-out');
  });

  it('answers a second sign-up for the same email the same way, and tells the owner by email', async () => {
    const again = await server.call('POST', '/v1/auth/register', {
      email: 'selim@example.com',
      password: await ph('some other password', 'selim@example.com'),
      displayName: 'Someone',
      adult: true,
    });
    expect(again).toMatchObject({ status: 202, body: { ok: true } });
    const mail = await server.call('GET', '/v1/dev/mail?to=selim@example.com');
    expect(mail.body.messages.at(-1).subject).toContain('already have an account');
  });

  it('lets a learner sign up with a Bangla nickname, waiting for the guardian', async () => {
    const result = await server.call('POST', '/v1/auth/register-learner', {
      username: 'Tuhin.07',
      pseudonym: 'তুহিন',
      password: await ph('a learner password', 'tuhin.07'),
      guardianEmail: 'Parent@example.com',
    });
    expect(result.status).toBe(202);
    const early = await server.call('POST', '/v1/auth/sign-in', {
      identifier: 'tuhin.07',
      password: await ph('a learner password', 'tuhin.07'),
    });
    expect(early.body).toEqual({ error: 'awaiting-guardian' });
    const taken = await server.call('POST', '/v1/auth/register-learner', {
      username: 'TUHIN.07',
      pseudonym: 'Another',
      password: await ph('a learner password', 'TUHIN.07'),
      guardianEmail: 'other@example.com',
    });
    expect(taken.body).toEqual({ error: 'username-taken' });
  });

  it('opens the learner account once the guardian approves it', async () => {
    const token = await linkTo('parent@example.com');
    expect((await server.call('POST', '/v1/auth/email-link', { token })).body).toMatchObject({
      purpose: 'approve-learner',
      displayName: 'তুহিন',
      username: 'tuhin.07',
    });
    expect((await server.call('POST', '/v1/auth/approve-learner', { token })).status).toBe(200);
    const signIn = await server.call('POST', '/v1/auth/sign-in', {
      identifier: 'Tuhin.07',
      password: await ph('a learner password', 'Tuhin.07'),
    });
    expect(signIn.status).toBe(200);
    expect((await server.call('GET', '/v1/me')).body.user).toMatchObject({
      kind: 'learner',
      ownAccount: true,
      account: 'individual',
    });
  });

  it('resets a learner password through the guardian, ending every session', async () => {
    expect(
      (await server.call('POST', '/v1/auth/forgot-password', { identifier: 'tuhin.07' })).status,
    ).toBe(202);
    const token = await linkTo('parent@example.com');
    const link = await server.call('POST', '/v1/auth/email-link', { token });
    expect(link.body).toMatchObject({ purpose: 'reset-password', signInName: 'tuhin.07' });
    const reset = await server.call('POST', '/v1/auth/reset-password', {
      token,
      password: await ph('a brand new password', link.body.signInName),
    });
    expect(reset.status).toBe(200);
    expect((await server.call('GET', '/v1/me')).status).toBe(401);
    const old = await server.call('POST', '/v1/auth/sign-in', {
      identifier: 'tuhin.07',
      password: await ph('a learner password', 'tuhin.07'),
    });
    expect(old.status).toBe(401);
    const fresh = await server.call('POST', '/v1/auth/sign-in', {
      identifier: 'tuhin.07',
      password: await ph('a brand new password', 'tuhin.07'),
    });
    expect(fresh.status).toBe(200);
  });

  it('answers a reset request for an unknown name the same way', async () => {
    const result = await server.call('POST', '/v1/auth/forgot-password', {
      identifier: 'nobody-here',
    });
    expect(result).toMatchObject({ status: 202, body: { ok: true } });
  });

  it("keeps an adult mobile number in one form, refuses a wrong one, and never a learner's", async () => {
    const db = database(server.env.DB);
    const sign = async (email: string, phone?: string) =>
      server.call('POST', '/v1/auth/register', {
        email,
        password: await ph('a long enough password', email),
        displayName: 'Phone',
        adult: true,
        ...(phone === undefined ? {} : { phone }),
      });
    expect((await sign('phone@example.com', '০১৭১২-৩৪৫৬৭৮')).status).toBe(202);
    expect(await sign('wrong@example.com', '01212345678')).toMatchObject({
      status: 400,
      body: { error: 'bad-phone' },
    });
    // A page kept open since before the number was asked for still works.
    expect((await sign('older@example.com')).status).toBe(202);
    const rows = await db.select({ email: users.email, phone: users.phone }).from(users);
    expect(rows.find((r) => r.email === 'phone@example.com')?.phone).toBe('+8801712345678');
    expect(rows.find((r) => r.email === 'older@example.com')?.phone).toBeNull();
    expect(rows.some((r) => r.email === 'wrong@example.com')).toBe(false);
    await expect(
      db.insert(users).values({ kind: 'learner', displayName: 'L', phone: '+8801712345678' }),
    ).rejects.toThrow();
  });
});
