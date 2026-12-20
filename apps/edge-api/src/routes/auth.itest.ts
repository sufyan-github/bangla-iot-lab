import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { database } from '../db/client';
import { hashCode } from '../auth/crypto';
import { schoolMemberships, schools, teacherInvites, users } from '../db/schema';
import { testServer } from '../test-env';

describe('sign-up, sign-in and who is signed in, on D1', () => {
  let server: Awaited<ReturnType<typeof testServer>>;
  beforeAll(async () => {
    server = await testServer({ PASSWORD_ROUNDS: '10000' });
  });
  afterAll(() => server.dispose());

  const teacher = {
    email: 'Rahima@example.com',
    password: 'a long enough password',
    displayName: 'Rahima',
    schoolName: 'Test School',
  };

  it('answers its health check', async () => {
    expect((await server.call('GET', '/v1/health')).body).toEqual({ ok: true });
  });

  it('signs a teacher up, with a confirmation email and a school waiting for approval', async () => {
    const result = await server.call('POST', '/v1/auth/sign-up', teacher);
    expect(result.status).toBe(202);
    const mail = await server.call('GET', '/v1/dev/mail?to=rahima@example.com');
    expect(mail.body.messages).toHaveLength(1);
    expect(mail.body.messages[0].text).toContain('/account/verify#');
    expect((await server.call('POST', '/v1/auth/sign-up', teacher)).body).toEqual({
      error: 'email-taken',
    });
  });

  it('refuses a sign-in before the email is confirmed, and a wrong password', async () => {
    expect(
      (
        await server.call('POST', '/v1/auth/sign-in', {
          identifier: teacher.email,
          password: 'wrong password',
        })
      ).status,
    ).toBe(401);
    const early = await server.call('POST', '/v1/auth/sign-in', {
      identifier: teacher.email,
      password: teacher.password,
    });
    expect(early.body).toEqual({ error: 'email-not-verified' });
  });

  it('signs in once confirmed, says who it is and that the plan is free, then signs out', async () => {
    await database(server.env.DB)
      .update(users)
      .set({ emailVerifiedAt: new Date() })
      .where(eq(users.email, 'rahima@example.com'));
    const signIn = await server.call('POST', '/v1/auth/sign-in', {
      identifier: 'RAHIMA@example.com',
      password: teacher.password,
    });
    expect(signIn.status).toBe(200);
    expect(signIn.setCookie).toMatch(/bl_session=.+; .*HttpOnly/);
    const me = await server.call('GET', '/v1/me');
    expect(me.body.user).toMatchObject({
      displayName: 'Rahima',
      account: 'staff',
      plan: 'free',
      paidUntil: null,
    });
    expect(me.body.schools).toHaveLength(2);
    expect(me.body.schools[0].schoolStatus).toBe('pending');
    await server.call('POST', '/v1/auth/sign-out');
    expect((await server.call('GET', '/v1/me')).status).toBe(401);
  });

  it('refuses a change from another site, and a body that does not fit', async () => {
    const other = await server.call(
      'POST',
      '/v1/auth/sign-in',
      {},
      { origin: 'https://evil.example' },
    );
    expect(other.body).toEqual({ error: 'wrong-origin' });
    const bad = await server.call('POST', '/v1/auth/sign-up', { email: 'not an email' });
    expect(bad.status).toBe(400);
  });

  it('refuses an invitation code that does not work, and keeps no account for it', async () => {
    const result = await server.call('POST', '/v1/auth/sign-up', {
      email: 'karim@example.com',
      password: 'another long password',
      displayName: 'Karim',
      inviteCode: 'ABCD-EFGH-JKMN',
    });
    expect(result.body).toEqual({ error: 'no-such-invite' });
    const left = await database(server.env.DB)
      .select()
      .from(users)
      .where(eq(users.email, 'karim@example.com'));
    expect(left).toHaveLength(0);
  });

  it('signs a teacher up with a working invitation, once only', async () => {
    const db = database(server.env.DB);
    const [school] = await db.select({ id: schools.id }).from(schools).limit(1);
    const [admin] = await db
      .select({ id: users.id })
      .from(users)
      .where(eq(users.email, 'rahima@example.com'));
    await db.insert(teacherInvites).values({
      schoolId: school!.id,
      createdBy: admin!.id,
      codeHash: await hashCode('WXYZ-2345-6789'),
      expiresAt: new Date(Date.now() + 86_400_000),
    });
    const joined = await server.call('POST', '/v1/auth/sign-up', {
      email: 'nadia@example.com',
      password: 'yet another long password',
      displayName: 'Nadia',
      inviteCode: 'wxyz 2345 6789',
    });
    expect(joined.status).toBe(202);
    const [nadia] = await db
      .select({ id: users.id })
      .from(users)
      .where(eq(users.email, 'nadia@example.com'));
    const roles = await db
      .select()
      .from(schoolMemberships)
      .where(eq(schoolMemberships.userId, nadia!.id));
    expect(roles.map((r) => [r.schoolId, r.role])).toEqual([[school!.id, 'teacher']]);
    const again = await server.call('POST', '/v1/auth/sign-up', {
      email: 'other@example.com',
      password: 'yet another long password',
      displayName: 'Other',
      inviteCode: 'WXYZ-2345-6789',
    });
    expect(again.body).toEqual({ error: 'no-such-invite' });
  });
});
