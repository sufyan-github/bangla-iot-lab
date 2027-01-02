import { prehashPassword } from '@banglalab/shared/password';
import { eq, sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { database } from './db/client';
import { schools, users } from './db/schema';
import { testServer } from './test-env';

/** Who hears of a school's approval, and when (D-173). */
describe('emails about a school on D1', () => {
  let server: Awaited<ReturnType<typeof testServer>>;
  let db: ReturnType<typeof database>;
  const OWNER = 'owner@example.com';
  const password = (email: string) => prehashPassword('a long enough password', email, 1000);
  const mailTo = async (to: string) =>
    (await server.call('GET', `/v1/dev/mail?to=${to}`)).body.messages as {
      subject: string;
      text: string;
    }[];
  const about = async (to: string, subject: string) =>
    (await mailTo(to)).filter((m) => m.subject.includes(subject));
  const ASKED = 'নতুন বিদ্যালয় অনুমোদন চেয়েছে';
  const APPROVED = 'আপনার বিদ্যালয় অনুমোদন পেয়েছে';
  const signIn = async (email: string) => {
    server.signOutLocally();
    expect(
      (
        await server.call('POST', '/v1/auth/sign-in', {
          identifier: email,
          password: await password(email),
        })
      ).status,
    ).toBe(200);
  };
  const register = async (email: string) => {
    server.signOutLocally();
    await server.call('POST', '/v1/auth/register', {
      email,
      password: await password(email),
      displayName: email.split('@')[0],
      adult: true,
    });
  };
  const verify = async (email: string) => {
    const link = (await mailTo(email))
      .map((m) => /verify#([\w-]+)/.exec(m.text)?.[1])
      .find(Boolean);
    expect((await server.call('POST', '/v1/auth/verify-email', { token: link })).status).toBe(200);
  };
  const act = async (id: string, action: string) =>
    (await server.office('POST', `/v1/owner/schools/${id}/${action}`)).status;
  const idOf = async (name: string) =>
    (await db.select().from(schools).where(eq(schools.name, name)))[0]!.id;

  beforeAll(async () => {
    server = await testServer({ PASSWORD_ROUNDS: '10000', SCHOOLS: 'open' });
    db = database(server.env.DB);
    await register(OWNER);
    await verify(OWNER);
    await db.update(users).set({ platformRole: 'platform_admin' }).where(eq(users.email, OWNER));
  });
  afterAll(() => server.dispose());

  it('tells the owner once the teacher has confirmed their email, not before', async () => {
    server.signOutLocally();
    await server.call('POST', '/v1/auth/sign-up', {
      email: 'rina@example.com',
      password: await password('rina@example.com'),
      displayName: 'রিনা পারভীন',
      schoolName: 'পদ্মা উচ্চ বিদ্যালয়',
      district: 'রাজশাহী',
    });
    expect(await about(OWNER, ASKED)).toHaveLength(0);
    await verify('rina@example.com');
    const [mail, ...more] = await about(OWNER, ASKED);
    expect(more).toHaveLength(0);
    expect(mail!.subject).toContain('পদ্মা উচ্চ বিদ্যালয়');
    for (const fact of ['রাজশাহী', 'রিনা পারভীন', 'rina@example.com', 'https://office.example']) {
      expect(mail!.text).toContain(fact);
    }
  });

  it('tells the teacher of the first approval only', async () => {
    await signIn(OWNER);
    const id = await idOf('পদ্মা উচ্চ বিদ্যালয়');
    for (const action of ['activate', 'activate', 'suspend', 'activate', 'close', 'reopen']) {
      expect(await act(id, action)).toBe(200);
    }
    const told = await about('rina@example.com', APPROVED);
    expect(told).toHaveLength(1);
    expect(told[0]!.text).toContain('http://localhost:4001/account');
  });

  it('tells the owner at once of someone whose account was there already', async () => {
    await register('salma@example.com');
    await verify('salma@example.com');
    // An adult on their own is no news to the owner.
    expect(await about(OWNER, ASKED)).toHaveLength(1);
    await server.call('POST', '/v1/schools', { schoolName: 'Salma School' });
    const asked = await about(OWNER, 'Salma School');
    expect(asked).toHaveLength(1);
    expect(asked[0]!.text).not.toContain('জেলা');
  });

  it('writes to no address that was not confirmed', async () => {
    server.signOutLocally();
    await server.call('POST', '/v1/auth/sign-up', {
      email: 'unknown@example.com',
      password: await password('unknown@example.com'),
      displayName: 'X',
      schoolName: 'Unconfirmed School',
    });
    await signIn(OWNER);
    expect(await act(await idOf('Unconfirmed School'), 'activate')).toBe(200);
    expect(await about('unknown@example.com', APPROVED)).toHaveLength(0);
  });

  it('approves the school even when the email cannot be sent', async () => {
    const id = await idOf('Salma School');
    await db.run(sql`ALTER TABLE dev_mail RENAME TO dev_mail_away`);
    expect(await act(id, 'activate')).toBe(200);
    await db.run(sql`ALTER TABLE dev_mail_away RENAME TO dev_mail`);
    const [school] = await db.select().from(schools).where(eq(schools.id, id));
    expect(school!.status).toBe('active');
  });
});
