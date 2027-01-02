import { prehashPassword } from '@banglalab/shared/password';
import { eq } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { database } from '../db/client';
import { classes, schools, users } from '../db/schema';
import { cleanAccounts, runRetention } from '../retention';
import { testServer } from '../test-env';

type Server = Awaited<ReturnType<typeof testServer>>;
const DAY = 86_400_000;

/** Class codes, the teacher's list and the owner's approval (D-172). */
describe('classes on D1', () => {
  let server: Server;
  let db: ReturnType<typeof database>;
  const password = (email: string) => prehashPassword('a long enough password', email, 1000);
  /** Each person's own way of calling, as from a browser of theirs. */
  const signIn = async (email: string) => {
    server.signOutLocally();
    const answer = await server.call('POST', '/v1/auth/sign-in', {
      identifier: email,
      password: await password(email),
    });
    expect(answer.status).toBe(200);
  };
  const confirm = (email: string) =>
    db.update(users).set({ emailVerifiedAt: new Date() }).where(eq(users.email, email));
  const teacher = async (email: string, schoolName = 'Test School') => {
    await server.call('POST', '/v1/auth/sign-up', {
      email,
      password: await password(email),
      displayName: email.split('@')[0],
      schoolName,
    });
    await confirm(email);
    await signIn(email);
    return (await server.call('GET', '/v1/me')).body.schools[0].schoolId as string;
  };
  const approve = async (schoolId: string) => {
    await signIn('owner@example.com');
    expect((await server.office('POST', `/v1/owner/schools/${schoolId}/activate`)).status).toBe(
      200,
    );
  };
  const make = (schoolId: string, name: string) =>
    server.call('POST', '/v1/classes', { schoolId, name, grade: 7, schoolConsent: true });
  const codeOf = async (classId: string) => {
    const list = await server.call('GET', '/v1/classes');
    return list.body.classes.find((c: { id: string }) => c.id === classId).joinCode as string;
  };
  const join = (code: string, pseudonym: string) => {
    server.signOutLocally();
    return server.call('POST', '/v1/join', { code, pseudonym });
  };
  const step = (lessonId: string, n: number, outcome = 'step-done', at = Date.now()) =>
    server.call('POST', '/v1/progress', {
      events: [{ id: randomUUID(), lessonId, step: n, outcome, at: new Date(at).toISOString() }],
    });

  beforeAll(async () => {
    server = await testServer({ PASSWORD_ROUNDS: '10000', SCHOOLS: 'open' });
    db = database(server.env.DB);
    await server.call('POST', '/v1/auth/register', {
      email: 'owner@example.com',
      password: await password('owner@example.com'),
      displayName: 'Owner',
      adult: true,
    });
    await db
      .update(users)
      .set({ emailVerifiedAt: new Date(), platformRole: 'platform_admin' })
      .where(eq(users.email, 'owner@example.com'));
  });
  afterAll(() => server.dispose());

  let schoolId = '';
  let classId = '';
  let code = '';
  let key = '';

  it('lets a teacher make a class only once the owner has approved the school', async () => {
    schoolId = await teacher('rina@example.com');
    expect((await make(schoolId, 'সপ্তম ক')).body).toEqual({ error: 'not-a-teacher-here' });
    await approve(schoolId);
    await signIn('rina@example.com');
    const made = await make(schoolId, 'সপ্তম ক');
    expect(made.status).toBe(201);
    classId = made.body.id;
    const list = await server.call('GET', '/v1/classes');
    expect(list.body.classes[0]).toMatchObject({ name: 'সপ্তম ক', learners: 0 });
    code = list.body.classes[0].joinCode;
    expect(code).toMatch(/^\w{4}-\w{4}$/);
    const days = (Date.parse(list.body.classes[0].joinCodeExpiresAt) - Date.now()) / DAY;
    expect(days).toBeGreaterThan(13.9);
    expect(days).toBeLessThan(14.1);
  });

  it('asks the school’s permission before a class is made', async () => {
    const answer = await server.call('POST', '/v1/classes', { schoolId, name: 'x', grade: 7 });
    expect(answer.status).toBe(400);
  });

  it('lets a learner in with the code and a nickname, and says what today’s lesson is', async () => {
    await server.call('POST', `/v1/classes/${classId}/assignments`, { lessonId: 'led-loop' });
    await server.call('POST', `/v1/classes/${classId}/assignments`, { lessonId: 'push-button' });
    // However it is typed.
    const joined = await join(code.toLowerCase().replace('-', ' '), 'তারা');
    expect(joined.status).toBe(201);
    expect(joined.body).toMatchObject({ className: 'সপ্তম ক', lessonId: 'push-button' });
    key = joined.body.key;
    expect(key).toMatch(/^\w{4}-\w{4}-\w{4}$/);
    const me = await server.call('GET', '/v1/me');
    expect(me.body.user).toMatchObject({ kind: 'learner', account: 'class', username: null });
    expect(me.body.classes).toHaveLength(1);
    const set = await server.call('GET', '/v1/assignments');
    expect(set.body.assignments.map((a: { lessonId: string }) => a.lessonId)).toEqual([
      'push-button',
      'led-loop',
    ]);
    // Nothing that says who they are is kept.
    const [row] = await db.select().from(users).where(eq(users.id, me.body.user.id));
    expect(row).toMatchObject({ email: null, phone: null, username: null, passwordHash: null });
    expect(row!.signInKeyHash).not.toContain(key.replaceAll('-', ''));
  });

  it('refuses a nickname in use, a wrong code, and a grown-up', async () => {
    expect((await join(code, 'তারা')).body).toEqual({ error: 'pseudonym-taken' });
    expect((await join('AAAA-AAAA', 'নদী')).body).toEqual({ error: 'no-such-code' });
    await signIn('rina@example.com');
    const own = await server.call('POST', '/v1/join', { code, pseudonym: 'রিনা' });
    expect(own.body).toEqual({ error: 'learners-only' });
  });

  it('signs a learner in on another phone with the key', async () => {
    server.signOutLocally();
    expect((await server.call('POST', '/v1/auth/key', { key: 'AAAA-AAAA-AAAA' })).status).toBe(401);
    expect((await server.call('POST', '/v1/auth/key', { key: key.toLowerCase() })).status).toBe(
      200,
    );
    expect((await server.call('GET', '/v1/me')).body.user.displayName).toBe('তারা');
  });

  it('shows the teacher each nickname’s steps in the lessons set, and no others', async () => {
    await step('push-button', 1);
    await step('push-button', 2);
    await step('push-button', 2);
    await step('led-loop', 1);
    await step('led-loop', 1, 'lesson-done');
    await step('private-try', 1);
    expect((await server.call('GET', `/v1/classes/${classId}/board`)).status).toBe(404);
    await join(code, 'নদী');
    await signIn('rina@example.com');
    const board = await server.call('GET', `/v1/classes/${classId}/board`);
    expect(board.body).toMatchObject({
      lessonId: 'push-button',
      lessons: ['push-button', 'led-loop'],
    });
    const seen = Object.fromEntries(
      board.body.learners.map((l: { pseudonym: string; steps: number; done: boolean }) => [
        l.pseudonym,
        [l.steps, l.done],
      ]),
    );
    expect(seen).toEqual({ তারা: [2, false], নদী: [0, false] });
    expect(Object.keys(board.body.learners[0]).sort()).toEqual([
      'done',
      'enrolment',
      'lastAt',
      'pseudonym',
      'steps',
    ]);
    const other = await server.call('GET', `/v1/classes/${classId}/board?lesson=led-loop`);
    expect(
      other.body.learners.find((l: { pseudonym: string }) => l.pseudonym === 'তারা'),
    ).toMatchObject({ steps: 1, done: true });
    const secret = await server.call('GET', `/v1/classes/${classId}/board?lesson=private-try`);
    expect(secret.status).toBe(404);
  });

  it('brings a lesson set before to the front when it is set again', async () => {
    await server.call('POST', `/v1/classes/${classId}/assignments`, { lessonId: 'led-loop' });
    const board = await server.call('GET', `/v1/classes/${classId}/board`);
    expect(board.body.lessons).toEqual(['led-loop', 'push-button']);
  });

  it('keeps every class from other teachers', async () => {
    const other = await teacher('karim@example.com', 'Other School');
    await approve(other);
    await signIn('karim@example.com');
    for (const [method, path, json] of [
      ['GET', `/v1/classes/${classId}/board`, undefined],
      ['POST', `/v1/classes/${classId}/join-code`, {}],
      ['POST', `/v1/classes/${classId}/archive`, {}],
      ['POST', `/v1/classes/${classId}/assignments`, { lessonId: 'led-loop' }],
    ] as const) {
      expect((await server.call(method, path, json)).status).toBe(404);
    }
    expect((await make(schoolId, 'x')).status).toBe(403);
    expect((await server.call('GET', `/v1/schools/${schoolId}/teachers`)).status).toBe(403);
  });

  it('gives a new code, a new key, and moves a learner', async () => {
    await signIn('rina@example.com');
    await server.call('POST', `/v1/classes/${classId}/join-code`, {});
    const fresh = await codeOf(classId);
    expect(fresh).not.toBe(code);
    expect((await join(code, 'মেঘ')).status).toBe(404);
    code = fresh;
    await signIn('rina@example.com');
    const learner = async (name: string, of = classId) =>
      (await server.call('GET', `/v1/classes/${of}/board`)).body.learners.find(
        (l: { pseudonym: string }) => l.pseudonym === name,
      )?.enrolment;
    const star = await learner('তারা');
    const renewed = await server.call('POST', `/v1/classes/${classId}/learners/${star}/key`, {});
    server.signOutLocally();
    expect((await server.call('POST', '/v1/auth/key', { key })).status).toBe(401);
    key = renewed.body.key;
    expect((await server.call('POST', '/v1/auth/key', { key })).status).toBe(200);
    await signIn('rina@example.com');
    const second = (await make(schoolId, 'সপ্তম খ')).body.id;
    const river = await learner('নদী');
    const moved = await server.call('POST', `/v1/classes/${classId}/learners/${river}/move`, {
      to: second,
    });
    expect(moved.status).toBe(200);
    expect(await learner('নদী')).toBeUndefined();
    expect(await learner('নদী', second)).toBeDefined();
  });

  it('closes the account of a learner taken out of their only class', async () => {
    const gone = await join(code, 'মেঘ');
    await signIn('rina@example.com');
    const board = await server.call('GET', `/v1/classes/${classId}/board`);
    const cloud = board.body.learners.find((l: { pseudonym: string }) => l.pseudonym === 'মেঘ');
    await server.call('POST', `/v1/classes/${classId}/learners/${cloud.enrolment}/remove`, {});
    server.signOutLocally();
    expect((await server.call('POST', '/v1/auth/key', { key: gone.body.key })).status).toBe(401);
    await cleanAccounts(db, new Date(Date.now() + 31 * DAY));
    const left = await db.select().from(users).where(eq(users.displayName, 'মেঘ'));
    expect(left).toHaveLength(0);
  });

  it('stops everything in a suspended school, and starts it again', async () => {
    await signIn('owner@example.com');
    await server.office('POST', `/v1/owner/schools/${schoolId}/suspend`);
    expect((await join(code, 'ঢেউ')).status).toBe(404);
    await signIn('rina@example.com');
    expect((await server.call('GET', `/v1/classes/${classId}/board`)).status).toBe(404);
    await approve(schoolId);
    expect((await join(code, 'ঢেউ')).status).toBe(201);
  });

  it('keeps a learner’s work past seven days while the class runs, and not after', async () => {
    server.signOutLocally();
    await server.call('POST', '/v1/auth/key', { key });
    const steps = async () =>
      (await server.call('GET', '/v1/me/progress')).body.lessons.length as number;
    const before = await steps();
    expect(before).toBeGreaterThan(0);
    await runRetention(db, new Date(Date.now() + 8 * DAY));
    expect(await steps()).toBe(before);
    await signIn('rina@example.com');
    expect((await server.call('POST', `/v1/classes/${classId}/archive`, {})).status).toBe(200);
    server.signOutLocally();
    await server.call('POST', '/v1/auth/key', { key });
    expect((await server.call('GET', '/v1/me')).body.classes).toHaveLength(0);
    await runRetention(db, new Date(Date.now() + 8 * DAY));
    expect(await steps()).toBe(0);
  });

  it('lets an adult with an account ask for classes, and a school invite a teacher', async () => {
    const email = 'salma@example.com';
    server.signOutLocally();
    await server.call('POST', '/v1/auth/register', {
      email,
      password: await password(email),
      displayName: 'Salma',
      adult: true,
    });
    await confirm(email);
    await signIn(email);
    const asked = await server.call('POST', '/v1/schools', { schoolName: 'Salma School' });
    expect(asked.status).toBe(201);
    expect((await server.call('GET', '/v1/me')).body.schools[0].schoolStatus).toBe('pending');
    expect((await server.call('POST', '/v1/schools', { schoolName: 'Two' })).status).toBe(409);
    // No one is invited to a school not approved yet.
    const at = `/v1/schools/${asked.body.schoolId}`;
    expect((await server.call('POST', `${at}/invites`, {})).status).toBe(403);
    await approve(asked.body.schoolId);
    await signIn(email);
    const invite = await server.call('POST', `${at}/invites`, {});
    await signIn('karim@example.com');
    expect(
      (await server.call('POST', '/v1/invites/accept', { code: invite.body.code })).status,
    ).toBe(200);
    expect(
      (await server.call('POST', '/v1/invites/accept', { code: invite.body.code })).status,
    ).toBe(404);
    await signIn(email);
    const teachers = await server.call('GET', `${at}/teachers`);
    expect(teachers.body.teachers.map((x: { admin: boolean }) => x.admin)).toEqual([true, false]);
    // The admin goes only after handing the school on.
    const close = async (who: string) =>
      server.call('POST', '/v1/me/close', { password: await password(who) });
    expect((await close(email)).body).toEqual({ error: 'admin-stays' });
    const heir = teachers.body.teachers[1].userId;
    expect((await server.call('POST', `${at}/teachers/${heir}/make-admin`, {})).status).toBe(200);
    expect((await close(email)).status).toBe(200);
  });

  it('closes the school and its classes with its last teacher', async () => {
    await signIn('rina@example.com');
    expect(
      (
        await server.call('POST', '/v1/me/close', {
          password: await password('rina@example.com'),
        })
      ).status,
    ).toBe(200);
    const [school] = await db.select().from(schools).where(eq(schools.id, schoolId));
    expect(school!.archivedAt).not.toBeNull();
    const left = await db.select().from(classes).where(eq(classes.schoolId, schoolId));
    expect(left.every((c) => c.archivedAt !== null && c.joinCode === null)).toBe(true);
  });
});

describe('classes while schools are closed (D-158)', () => {
  it('answers nothing', async () => {
    const server = await testServer({ PASSWORD_ROUNDS: '10000' });
    for (const path of ['/v1/classes', '/v1/schools/x/teachers']) {
      expect((await server.call('GET', path)).status).toBe(404);
    }
    for (const path of ['/v1/join', '/v1/auth/key', '/v1/schools', '/v1/invites/accept']) {
      expect((await server.call('POST', path, {})).status).toBe(404);
    }
    await server.dispose();
  });
});
