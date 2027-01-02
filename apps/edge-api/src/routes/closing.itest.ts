import { prehashPassword } from '@banglalab/shared/password';
import { eq, sql } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { database } from '../db/client';
import {
  classes,
  consentRecords,
  emailTokens,
  guardianLinks,
  paymentRequests,
  projects,
  projectVersions,
  schoolMemberships,
  schools,
  sessions,
  usageEvents,
  users,
} from '../db/schema';
import { cleanAccounts } from '../retention';
import { testServer } from '../test-env';

const DAY = 24 * 60 * 60 * 1000;
const WORDS = 'a long enough password';
const ph = (identifier: string, password = WORDS) => prehashPassword(password, identifier, 1000);

/** Closing accounts (D-100) and what becomes of them (D-156), on D1. */
describe('closing accounts', () => {
  let server: Awaited<ReturnType<typeof testServer>>;
  let db: ReturnType<typeof database>;
  beforeAll(async () => {
    server = await testServer({ PASSWORD_ROUNDS: '10000' });
    db = database(server.env.DB);
  });
  afterAll(() => server.dispose());
  beforeEach(() => server.signOutLocally());

  const mailTo = async (address: string) =>
    (await server.call('GET', `/v1/dev/mail?to=${address}`)).body.messages as { text: string }[];
  const tokenTo = async (address: string) =>
    (await mailTo(address)).at(-1)!.text.match(/#([A-Za-z0-9_-]{20,})/)![1]!;
  const signIn = async (identifier: string) =>
    server.call('POST', '/v1/auth/sign-in', { identifier, password: await ph(identifier) });
  const row = async (where: ReturnType<typeof sql>) =>
    (await db.select().from(users).where(where))[0]!;

  /** An adult on their own, email confirmed and signed in. */
  async function adult(email: string) {
    await server.call('POST', '/v1/auth/register', {
      email,
      password: await ph(email),
      displayName: 'Rahim',
      adult: true,
      phone: '01712345678',
    });
    await server.call('POST', '/v1/auth/verify-email', { token: await tokenTo(email) });
    return row(sql`email = ${email}`);
  }
  /** A learner with their own account; approved unless told otherwise. */
  async function learner(username: string, guardianEmail: string, approve = true) {
    await server.call('POST', '/v1/auth/register-learner', {
      username,
      pseudonym: 'Megh',
      password: await ph(username),
      guardianEmail,
    });
    if (approve) {
      await server.call('POST', '/v1/auth/approve-learner', {
        token: await tokenTo(guardianEmail),
      });
    }
    return row(sql`username = ${username}`);
  }

  it('an adult closes theirs with their password, and no way in remains', async () => {
    const email = 'rahim@example.com';
    await adult(email);
    expect(
      await server.call('POST', '/v1/me/close', { password: await ph(email, 'some other words') }),
    ).toMatchObject({ status: 401, body: { error: 'wrong-password' } });
    expect((await server.call('POST', '/v1/me/close', {})).status).toBe(401);
    expect((await server.call('GET', '/v1/me')).status).toBe(200);

    const closed = await server.call('POST', '/v1/me/close', { password: await ph(email) });
    expect(closed).toMatchObject({ status: 200, body: { ok: true } });
    expect((await server.call('GET', '/v1/me')).status).toBe(401);
    expect((await signIn(email)).status).toBe(401);
    const before = (await mailTo(email)).length;
    await server.call('POST', '/v1/auth/forgot-password', { identifier: email });
    expect(await mailTo(email)).toHaveLength(before);
  });

  it('a guardian closes a learner’s account by a link that goes only to them', async () => {
    const child = await learner('tara', 'tara.guardian@example.com');
    expect((await signIn('tara')).status).toBe(200);
    server.signOutLocally();
    const ask = (username: string, guardianEmail: string) =>
      server.call('POST', '/v1/auth/guardian-close', { username, guardianEmail });
    // The same answer whoever asks; a link only when both match.
    const before = (await mailTo('tara.guardian@example.com')).length;
    for (const [name, email] of [
      ['tara', 'stranger@example.com'],
      ['nobody', 'tara.guardian@example.com'],
    ] as const) {
      expect(await ask(name, email)).toMatchObject({ status: 202, body: { ok: true } });
    }
    expect(await mailTo('tara.guardian@example.com')).toHaveLength(before);
    expect(await mailTo('stranger@example.com')).toHaveLength(0);

    expect((await ask('Tara', 'Tara.Guardian@example.com')).status).toBe(202);
    const token = await tokenTo('tara.guardian@example.com');
    expect((await server.call('POST', '/v1/auth/close-account', { token })).status).toBe(200);
    expect((await server.call('POST', '/v1/auth/close-account', { token })).status).toBe(404);
    expect((await signIn('tara')).status).toBe(401);
    const [consent] = await db
      .select()
      .from(consentRecords)
      .where(eq(consentRecords.learnerId, child.id));
    expect(consent!.revokedAt).not.toBeNull();
  });

  it('leaves nothing without someone in charge', async () => {
    const head = await adult('head@example.com');
    server.signOutLocally();
    const teacher = await adult('teacher@example.com');
    const [school] = await db.insert(schools).values({ name: 'School' }).returning();
    await db.insert(schoolMemberships).values([
      { schoolId: school!.id, userId: head.id, role: 'school_admin' },
      { schoolId: school!.id, userId: teacher.id, role: 'teacher' },
    ]);
    const [made] = await db
      .insert(classes)
      .values({ schoolId: school!.id, teacherId: teacher.id, name: 'Seven', grade: 7 })
      .returning();
    const close = async (email: string) => {
      await signIn(email);
      return server.call('POST', '/v1/me/close', { password: await ph(email) });
    };
    // While another teacher is there to take the school over, its admin stays.
    expect(await close('head@example.com')).toMatchObject({
      status: 409,
      body: { error: 'admin-stays' },
    });
    expect((await close('teacher@example.com')).status).toBe(200);
    const [moved] = await db.select().from(classes).where(eq(classes.id, made!.id));
    expect(moved!.teacherId).toBe(head.id);
    await db.update(users).set({ platformRole: 'platform_admin' }).where(eq(users.id, head.id));
    expect(await close('head@example.com')).toMatchObject({
      status: 409,
      body: { error: 'owner-stays' },
    });
  });

  it('empties a closed account after 30 days, keeping its payments, and touches no other', async () => {
    const email = 'gone@example.com';
    const gone = await adult(email);
    const save = (name: string) =>
      server.call('POST', '/v1/projects', {
        document: { name, circuit: { schemaVersion: 3, parts: [], wires: [] }, programs: {} },
      });
    expect((await save('LED')).status).toBe(201);
    await db.insert(paymentRequests).values({
      userId: gone.id,
      trxId: 'TRX1',
      amount: 100,
      months: 1,
    });
    await db
      .insert(usageEvents)
      .values({ userId: gone.id, kind: 'page-open', occurredAt: new Date() });
    await server.call('POST', '/v1/me/close', { password: await ph(email) });
    server.signOutLocally();
    const stays = await adult('stays@example.com');
    await save('kept');

    const now = Date.now();
    await cleanAccounts(db, new Date(now + 29 * DAY));
    expect((await row(sql`id = ${gone.id}`)).email).toBe(email);

    expect(await cleanAccounts(db, new Date(now + 31 * DAY))).toMatchObject({
      erasedAccounts: expect.any(Number),
    });
    expect(await row(sql`id = ${gone.id}`)).toMatchObject({
      displayName: '',
      email: null,
      phone: null,
      passwordHash: null,
      erasedAt: expect.any(Date),
    });
    const count = async (
      table: typeof projects | typeof usageEvents | typeof sessions,
      column: string,
    ) =>
      (
        await db
          .select()
          .from(table)
          .where(sql`${sql.raw(column)} = ${gone.id}`)
      ).length;
    expect(await count(projects, 'owner_id')).toBe(0);
    expect(await count(usageEvents, 'user_id')).toBe(0);
    expect(await count(sessions, 'user_id')).toBe(0);
    expect(await db.select().from(projectVersions)).toHaveLength(1);
    expect(
      await db.select().from(paymentRequests).where(eq(paymentRequests.userId, gone.id)),
    ).toHaveLength(1);
    expect(await row(sql`id = ${stays.id}`)).toMatchObject({
      email: 'stays@example.com',
      deactivatedAt: null,
    });
    // Their email is theirs to sign up with again.
    expect((await adult(email)).id).not.toBe(gone.id);
  });

  it('closes sign-ups never finished, after 30 days', async () => {
    const waiting = await learner('waiting', 'waiting.guardian@example.com', false);
    const approved = await learner('approved', 'approved.guardian@example.com');
    await server.call('POST', '/v1/auth/register', {
      email: 'never@example.com',
      password: await ph('never@example.com'),
      displayName: 'N',
      adult: true,
    });
    const never = await row(sql`email = 'never@example.com'`);
    const now = Date.now();
    await cleanAccounts(db, new Date(now + 29 * DAY));
    expect((await row(sql`id = ${never.id}`)).deactivatedAt).toBeNull();
    await cleanAccounts(db, new Date(now + 31 * DAY));
    expect((await row(sql`id = ${never.id}`)).deactivatedAt).not.toBeNull();
    expect((await row(sql`id = ${waiting.id}`)).deactivatedAt).not.toBeNull();
    expect((await row(sql`id = ${approved.id}`)).deactivatedAt).toBeNull();

    await cleanAccounts(db, new Date(now + 62 * DAY));
    expect((await row(sql`id = ${waiting.id}`)).username).toBeNull();
    const links = await db
      .select()
      .from(guardianLinks)
      .where(eq(guardianLinks.learnerId, waiting.id));
    expect(links).toHaveLength(0);
    expect(
      await db.select().from(emailTokens).where(eq(emailTokens.userId, waiting.id)),
    ).toHaveLength(0);
  });
});
