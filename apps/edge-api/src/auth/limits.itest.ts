import { prehashPassword } from '@banglalab/shared/password';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { database } from '../db/client';
import { auditLogs, tries, users } from '../db/schema';
import { cleanAccounts } from '../retention';
import { testServer } from '../test-env';
import { EMAILS_ASKED, PASSWORD_TRIES } from './limits';

/** Trying too often, and a forgotten password (D-174). */
describe('signing in safely on D1', () => {
  let server: Awaited<ReturnType<typeof testServer>>;
  let db: ReturnType<typeof database>;
  const ph = (password: string, name: string) => prehashPassword(password, name, 1000);
  const FIRST = 'a long enough password';
  const mailTo = async (to: string) =>
    (await server.call('GET', `/v1/dev/mail?to=${to}`)).body.messages as {
      subject: string;
      text: string;
    }[];
  const linksTo = async (to: string, kind: string) =>
    (await mailTo(to)).flatMap((m) => {
      const token = new RegExp(`/account/${kind}#([\\w-]+)`).exec(m.text)?.[1];
      return token ? [token] : [];
    });
  const signIn = async (who: string, password: string) =>
    server.call('POST', '/v1/auth/sign-in', {
      identifier: who,
      password: await ph(password, who),
    });
  const forgot = (who: string) =>
    server.call('POST', '/v1/auth/forgot-password', { identifier: who });
  const reset = async (token: string, password: string, who: string) =>
    server.call('POST', '/v1/auth/reset-password', { token, password: await ph(password, who) });
  const register = async (email: string) =>
    server.call('POST', '/v1/auth/register', {
      email,
      password: await ph(FIRST, email),
      displayName: 'Rahim',
      adult: true,
    });
  const confirmed = async (email: string) => {
    await register(email);
    const [token] = await linksTo(email, 'verify');
    await server.call('POST', '/v1/auth/verify-email', { token });
    server.signOutLocally();
  };

  beforeAll(async () => {
    server = await testServer({ PASSWORD_ROUNDS: '10000', SCHOOLS: 'open' });
    db = database(server.env.DB);
  });
  beforeEach(() => server.signOutLocally());
  afterAll(() => server.dispose());

  it('pauses an account after many wrong passwords, and a name with no account alike', async () => {
    await confirmed('rahim@example.com');
    for (const who of ['rahim@example.com', 'nobody@example.com']) {
      const wrong = await ph('not the password', who);
      const answers = await Promise.all(
        Array.from({ length: PASSWORD_TRIES.most + 5 }, () =>
          server.call('POST', '/v1/auth/sign-in', { identifier: who, password: wrong }),
        ),
      );
      const count = (status: number) => answers.filter((a) => a.status === status).length;
      expect([count(401), count(429)]).toEqual([PASSWORD_TRIES.most, 5]);
    }
    // The right password does not help while it is paused.
    expect((await signIn('rahim@example.com', FIRST)).body).toEqual({ error: 'sign-in-paused' });
    const logged = await db.select().from(auditLogs);
    const times = (action: string) => logged.filter((l) => l.action === action).length;
    expect(times('auth.wrong-password')).toBe(PASSWORD_TRIES.most);
    expect(times('auth.sign-in-paused')).toBe(1);
    // What was typed is not kept.
    expect(JSON.stringify(await db.select().from(tries))).not.toContain('example.com');
  });

  it('opens a paused account again with a new password, or when the time is over', async () => {
    await forgot('rahim@example.com');
    const [token] = await linksTo('rahim@example.com', 'reset');
    expect((await reset(token!, 'another long password', 'rahim@example.com')).status).toBe(200);
    expect((await signIn('rahim@example.com', 'another long password')).status).toBe(200);
    const wait = new Date(Date.now() + PASSWORD_TRIES.forMs + 1000);
    await cleanAccounts(db, wait);
    expect((await signIn('nobody@example.com', FIRST)).status).toBe(401);
  });

  it('counts afresh after the right password', async () => {
    await confirmed('fresh@example.com');
    for (let round = 0; round < 2; round++) {
      for (let i = 0; i < PASSWORD_TRIES.most - 1; i++) await signIn('fresh@example.com', 'wrong');
      expect((await signIn('fresh@example.com', FIRST)).status).toBe(200);
    }
  });

  it('sends only so many emails to one name, and says so to anyone alike', async () => {
    await confirmed('flood@example.com');
    const before = (await mailTo('flood@example.com')).length;
    const answers = await Promise.all(
      Array.from({ length: 30 }, () => forgot('flood@example.com')),
    );
    // Signing up asked for one of them.
    const left = EMAILS_ASKED.most - 1;
    expect(answers.filter((a) => a.status === 202)).toHaveLength(left);
    expect((await mailTo('flood@example.com')).length - before).toBe(left);
    const none = [];
    for (let i = 0; i < EMAILS_ASKED.most + 1; i++) none.push(await forgot('none@example.com'));
    expect(none.map((a) => a.status)).toEqual([...Array(EMAILS_ASKED.most).fill(202), 429]);
    expect(none.at(-1)!.body).toEqual(answers.find((a) => a.status === 429)!.body);
    expect(await mailTo('none@example.com')).toHaveLength(0);
  });

  it('lets any of the links asked for work, once, and then none', async () => {
    await confirmed('twice@example.com');
    await forgot('twice@example.com');
    await forgot('twice@example.com');
    const [first, second] = await linksTo('twice@example.com', 'reset');
    expect((await reset(first!, 'another long password', 'twice@example.com')).status).toBe(200);
    for (const link of [first!, second!]) {
      expect((await reset(link, 'a third long password', 'twice@example.com')).status).toBe(404);
    }
    const told = (await mailTo('twice@example.com')).filter((m) =>
      m.subject.includes('Your password was changed'),
    );
    expect(told).toHaveLength(1);
  });

  it('helps someone who never confirmed their email, and confirms it with the reset', async () => {
    await register('late@example.com');
    expect((await signIn('late@example.com', FIRST)).body.error).toBe('email-not-verified');
    await forgot('late@example.com');
    const [token] = await linksTo('late@example.com', 'reset');
    await reset(token!, 'another long password', 'late@example.com');
    expect((await signIn('late@example.com', 'another long password')).status).toBe(200);
  });

  it('confirms no email by a link the owner handed on', async () => {
    await register('handed@example.com');
    await confirmed('owner@example.com');
    await db
      .update(users)
      .set({ platformRole: 'platform_admin' })
      .where(eq(users.email, 'owner@example.com'));
    await signIn('owner@example.com', FIRST);
    const [person] = await db.select().from(users).where(eq(users.email, 'handed@example.com'));
    const made = await server.office('POST', `/v1/owner/people/${person!.id}/reset-link`, {});
    server.signOutLocally();
    await reset(made.body.link.split('#')[1], 'another long password', 'handed@example.com');
    expect((await signIn('handed@example.com', 'another long password')).body.error).toBe(
      'email-not-verified',
    );
  });

  it('asks a guardian again when a learner not yet approved forgets a password', async () => {
    await server.call('POST', '/v1/auth/register-learner', {
      username: 'tuhin7',
      pseudonym: 'Tuhin',
      password: await ph(FIRST, 'tuhin7'),
      guardianEmail: 'ma@example.com',
    });
    await forgot('tuhin7');
    expect(await linksTo('ma@example.com', 'approve')).toHaveLength(2);
    expect(await linksTo('ma@example.com', 'reset')).toHaveLength(0);
  });

  it('tells a teacher’s sign-up nothing of who has an account, only the address itself', async () => {
    await confirmed('known@example.com');
    const ask = async (email: string, extra: object) =>
      server.call('POST', '/v1/auth/sign-up', {
        email,
        password: await ph(FIRST, email),
        displayName: 'X',
        ...extra,
      });
    const known = await ask('known@example.com', { schoolName: 'S' });
    const fresh = await ask('fresh-teacher@example.com', { schoolName: 'S' });
    expect([known.status, known.body]).toEqual([fresh.status, fresh.body]);
    expect((await mailTo('known@example.com')).at(-1)!.text).toContain('ক্লাস খুলতে চাই');
    const code = { inviteCode: 'AAAA-AAAA-AAAA' };
    expect((await ask('known@example.com', code)).status).toBe(404);
    expect((await ask('unknown@example.com', code)).status).toBe(404);
  });

  it('limits one connection as well, by Cloudflare’s counter', async () => {
    const from = { 'cf-connecting-ip': '203.0.113.7' };
    const statuses = [];
    for (let i = 0; i < 12; i++) {
      const password = await ph('wrong', 'one@example.com');
      statuses.push(
        (
          await server.call(
            'POST',
            '/v1/auth/sign-in',
            { identifier: 'one@example.com', password },
            from,
          )
        ).status,
      );
    }
    expect(statuses[0]).toBe(401);
    expect(statuses.at(-1)).toBe(429);
  });
});
