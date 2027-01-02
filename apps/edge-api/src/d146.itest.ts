import { prehashPassword } from '@banglalab/shared/password';
import { eq, sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { database } from './db/client';
import { uuidv7 } from './db/ids';
import { progressEvents, projects, projectVersions, usageEvents, users } from './db/schema';
import { runRetention } from './retention';
import { extendPaidUntil } from './routes/owner-payments';
import { testServer } from './test-env';

const DAY = 24 * 60 * 60 * 1000;
const ph = (password: string, identifier: string) => prehashPassword(password, identifier, 1000);

describe('usage, bKash payments and the 7-day rule (D-146)', () => {
  let server: Awaited<ReturnType<typeof testServer>>;
  let db: ReturnType<typeof database>;
  const ids: Record<string, string> = {};

  /** Signs up an adult, confirms the email and leaves them signed in. */
  async function adult(name: string) {
    const email = `${name}@example.com`;
    await server.call('POST', '/v1/auth/register', {
      email,
      password: await ph('a long enough password', email),
      displayName: name,
      adult: true,
    });
    const mail = await server.call('GET', `/v1/dev/mail?to=${email}`);
    const token = mail.body.messages.at(-1).text.match(/#([A-Za-z0-9_-]{20,})/)[1];
    await server.call('POST', '/v1/auth/verify-email', { token });
    const [row] = await db.select({ id: users.id }).from(users).where(eq(users.email, email));
    ids[name] = row!.id;
  }

  beforeAll(async () => {
    server = await testServer({ PASSWORD_ROUNDS: '10000' });
    db = database(server.env.DB);
    await adult('owner');
    await db.update(users).set({ platformRole: 'platform_admin' }).where(eq(users.id, ids.owner!));
    await server.call('POST', '/v1/auth/sign-out');
    await adult('student');
  });
  afterAll(() => server.dispose());

  it('keeps usage once per event, and nothing from the future or long ago', async () => {
    const now = Date.now();
    const lesson = uuidv7();
    const events = [
      { id: lesson, kind: 'lesson-open', detail: 'blink-led', at: new Date(now).toISOString() },
      { id: uuidv7(), kind: 'time-spent', seconds: 600, at: new Date(now).toISOString() },
      { id: uuidv7(), kind: 'program-run', at: new Date(now + DAY).toISOString() },
      { id: uuidv7(), kind: 'circuit-made', at: new Date(now - 30 * DAY).toISOString() },
    ];
    expect((await server.call('POST', '/v1/usage', { events })).body).toEqual({
      ok: true,
      kept: 2,
    });
    // Sent again after being offline: still once.
    await server.call('POST', '/v1/usage', { events: [events[0]] });
    const rows = await db.select().from(usageEvents).where(eq(usageEvents.userId, ids.student!));
    expect(rows.map((r) => r.kind).sort()).toEqual(['lesson-open', 'sign-in', 'time-spent']);
    // Typed content is refused: details are paths and ids only.
    const typed = await server.call('POST', '/v1/usage', {
      events: [
        { id: uuidv7(), kind: 'page-open', detail: 'my secret note', at: new Date().toISOString() },
      ],
    });
    expect(typed.status).toBe(400);
  });

  it('says payments are not open until the owner sets them up', async () => {
    const page = await server.call('GET', '/v1/payments');
    expect(page.body).toMatchObject({ open: false, bkashNumber: null, plan: 'free' });
    expect(
      (await server.call('POST', '/v1/payments', { trxId: 'ABC1234567', months: 1 })).body,
    ).toEqual({
      error: 'payments-closed',
    });
    // The owner's list is not on this server at all (D-175).
    expect((await server.call('GET', '/v1/owner/payments')).status).toBe(404);
  });

  it('takes a TrxID once payments are open, and lets the owner approve it', async () => {
    await server.call('POST', '/v1/auth/sign-out');
    await server.call('POST', '/v1/auth/sign-in', {
      identifier: 'owner@example.com',
      password: await ph('a long enough password', 'owner@example.com'),
    });
    const set = await server.office('PUT', '/v1/owner/payment-settings', {
      bkashNumber: '01712345678',
      prices: [
        { months: 12, amount: 1000 },
        { months: 1, amount: 100 },
      ],
      open: true,
    });
    expect(set.status).toBe(200);
    expect((await server.office('GET', '/v1/owner/usage')).body.people).toBe(2);

    await server.call('POST', '/v1/auth/sign-out');
    await server.call('POST', '/v1/auth/sign-in', {
      identifier: 'student@example.com',
      password: await ph('a long enough password', 'student@example.com'),
    });
    const page = await server.call('GET', '/v1/payments');
    expect(page.body).toMatchObject({ open: true, bkashNumber: '01712345678' });
    expect(page.body.prices.map((p: { months: number }) => p.months)).toEqual([1, 12]);
    expect(
      (await server.call('POST', '/v1/payments', { trxId: ' abc1234567 ', months: 1 })).status,
    ).toBe(202);
    expect(
      (await server.call('POST', '/v1/payments', { trxId: 'ABC1234567', months: 1 })).body,
    ).toEqual({
      error: 'trx-already-used',
    });
    expect(
      (await server.call('POST', '/v1/payments', { trxId: 'XYZ1234567', months: 2 })).body,
    ).toEqual({
      error: 'no-such-price',
    });

    await server.call('POST', '/v1/auth/sign-out');
    await server.call('POST', '/v1/auth/sign-in', {
      identifier: 'owner@example.com',
      password: await ph('a long enough password', 'owner@example.com'),
    });
    const list = await server.office('GET', '/v1/owner/payments?status=pending');
    expect(list.body.payments).toHaveLength(1);
    expect(list.body.payments[0]).toMatchObject({ trxId: 'ABC1234567', amount: 100, months: 1 });
    const id = list.body.payments[0].id;
    const approved = await server.office('POST', `/v1/owner/payments/${id}/approve`);
    expect(approved.status).toBe(200);
    expect((await server.office('POST', `/v1/owner/payments/${id}/approve`)).body).toEqual({
      error: 'not-waiting',
    });
    const [student] = await db.select().from(users).where(eq(users.id, ids.student!));
    expect(student!.paidUntil!.getTime()).toBeGreaterThan(Date.now() + 27 * DAY);
  });

  it('adds paid months from the end of the current paid time, and ends months sensibly', () => {
    const now = new Date('2026-01-31T10:00:00Z');
    expect(extendPaidUntil(null, 1, now).toISOString()).toBe('2026-02-28T10:00:00.000Z');
    const later = new Date('2026-06-15T00:00:00Z');
    expect(extendPaidUntil(later, 2, now).toISOString()).toBe('2026-08-15T00:00:00.000Z');
  });

  it('deletes a free account history older than 7 days, and keeps a paid one', async () => {
    // A third account, free, with old and new history; the student has paid.
    const freeId = uuidv7();
    await db
      .insert(users)
      .values({ id: freeId, kind: 'adult', displayName: 'Free', email: 'free@example.com' });
    const old = new Date(Date.now() - 8 * DAY);
    const recent = new Date(Date.now() - 2 * DAY);
    for (const userId of [freeId, ids.student!]) {
      await db.insert(usageEvents).values([
        { userId, kind: 'page-open', occurredAt: old },
        { userId, kind: 'page-open', occurredAt: recent },
      ]);
      await db.insert(progressEvents).values([
        {
          learnerId: userId,
          lessonId: 'blink-led',
          step: 1,
          outcome: 'step-done',
          clientEventId: uuidv7(),
          occurredAt: old,
        },
      ]);
      const stale = uuidv7();
      const active = uuidv7();
      await db.insert(projects).values([
        { id: stale, ownerId: userId, title: 'old', updatedAt: old, createdAt: old },
        { id: active, ownerId: userId, title: 'in use', updatedAt: recent, createdAt: old },
        // Four more, older than the week but newer than the first: with the one in use, the five kept.
        ...[1, 2, 3, 4].map((n) => ({
          ownerId: userId,
          title: `kept ${n}`,
          updatedAt: new Date(old.getTime() + n * 1000),
          createdAt: old,
        })),
      ]);
      await db.insert(projectVersions).values([
        { projectId: stale, version: 1, schemaVersion: 1, document: {}, createdAt: old },
        { projectId: active, version: 1, schemaVersion: 1, document: {}, createdAt: old },
        { projectId: active, version: 2, schemaVersion: 1, document: {}, createdAt: old },
        { projectId: active, version: 3, schemaVersion: 1, document: {}, createdAt: recent },
      ]);
    }
    const counts = await runRetention(db);
    expect(counts).toEqual({ usageEvents: 1, progressEvents: 1, projectVersions: 3, projects: 1 });

    const left = async (userId: string) => ({
      usage: (await db.select().from(usageEvents).where(eq(usageEvents.userId, userId))).length,
      projects: (await db.select().from(projects).where(eq(projects.ownerId, userId))).map(
        (p) => p.title,
      ),
      versions: (
        await db
          .select({ v: projectVersions.version })
          .from(projectVersions)
          .innerJoin(projects, eq(projects.id, projectVersions.projectId))
          .where(eq(projects.ownerId, userId))
      ).map((r) => r.v),
    });
    const free = await left(freeId);
    expect(free).toMatchObject({ usage: 1, versions: [3] });
    expect(free.projects.sort()).toEqual(['in use', 'kept 1', 'kept 2', 'kept 3', 'kept 4']);
    const paid = await left(ids.student!);
    expect(paid.projects).toHaveLength(6);
    expect(paid.versions).toHaveLength(4);
    // The owner's own use is not touched, and the run is recorded with counts only.
    const [audit] = await db.all<{ metadata: string }>(
      sql`SELECT metadata FROM audit_logs WHERE action = 'retention.free-history'`,
    );
    expect(JSON.parse(audit!.metadata)).toEqual(counts);
  });
});
