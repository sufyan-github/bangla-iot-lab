import { prehashPassword } from '@banglalab/shared/password';
import { eq, sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { database } from '../db/client';
import { uuidv7 } from '../db/ids';
import { progressEvents, projects, projectVersions, users } from '../db/schema';
import { runRetention } from '../retention';
import { testServer } from '../test-env';

const DAY = 24 * 60 * 60 * 1000;
const ph = (password: string, identifier: string) => prehashPassword(password, identifier, 1000);
const doc = (name: string, extra: Record<string, unknown> = {}) => ({
  name,
  circuit: { schemaVersion: 3, parts: [], wires: [] },
  programs: {},
  ...extra,
});

describe('circuits and lesson progress kept in the account, on D1 (D-146)', () => {
  let server: Awaited<ReturnType<typeof testServer>>;
  let db: ReturnType<typeof database>;
  let userId = '';

  beforeAll(async () => {
    server = await testServer({ PASSWORD_ROUNDS: '10000' });
    db = database(server.env.DB);
    const email = 'maker@example.com';
    await server.call('POST', '/v1/auth/register', {
      email,
      password: await ph('a long enough password', email),
      displayName: 'Maker',
      adult: true,
    });
    const mail = await server.call('GET', `/v1/dev/mail?to=${email}`);
    const token = mail.body.messages.at(-1).text.match(/#([A-Za-z0-9_-]{20,})/)[1];
    await server.call('POST', '/v1/auth/verify-email', { token });
    userId = (await db.select({ id: users.id }).from(users).where(eq(users.email, email)))[0]!.id;
  });
  afterAll(() => server.dispose());

  it('saves a circuit, then new versions of it, and opens the newest', async () => {
    const first = await server.call('POST', '/v1/projects', { document: doc('LED জ্বালাও') });
    expect(first.status).toBe(201);
    expect(first.body.version).toBe(1);
    const second = await server.call('POST', '/v1/projects', {
      id: first.body.id,
      document: doc('LED জ্বালাও ২', { sheet: { gates: [] } }),
    });
    expect(second.body).toEqual({ id: first.body.id, version: 2 });
    const list = await server.call('GET', '/v1/projects');
    expect(list.body.projects).toHaveLength(1);
    expect(list.body.projects[0]).toMatchObject({ title: 'LED জ্বালাও ২', version: 2 });
    const opened = await server.call('GET', `/v1/projects/${first.body.id}`);
    expect(opened.body).toMatchObject({
      version: 2,
      document: { name: 'LED জ্বালাও ২', sheet: { gates: [] } },
    });
  });

  it('refuses another person circuit, a removed one, and one too large', async () => {
    expect((await server.call('GET', `/v1/projects/${uuidv7()}`)).status).toBe(404);
    const made = await server.call('POST', '/v1/projects', { document: doc('to remove') });
    expect((await server.call('POST', `/v1/projects/${made.body.id}/remove`, {})).status).toBe(200);
    expect((await server.call('GET', `/v1/projects/${made.body.id}`)).status).toBe(404);
    const huge = await server.call('POST', '/v1/projects', {
      document: doc('huge', { observations: 'x'.repeat(600 * 1024) }),
    });
    expect(huge).toMatchObject({ status: 413, body: { error: 'too-large' } });
  });

  it('keeps progress once per event and sums it per lesson', async () => {
    const id = uuidv7();
    const now = new Date().toISOString();
    const events = [
      { id, lessonId: 'blink-led', step: 0, outcome: 'step-done', at: now },
      { id: uuidv7(), lessonId: 'blink-led', step: 1, outcome: 'step-done', at: now },
      { id: uuidv7(), lessonId: 'blink-led', step: 1, outcome: 'lesson-done', at: now },
    ];
    expect((await server.call('POST', '/v1/progress', { events })).body).toEqual({ kept: 3 });
    expect((await server.call('POST', '/v1/progress', { events: [events[0]] })).body).toEqual({
      kept: 0,
    });
    const mine = await server.call('GET', '/v1/me/progress');
    expect(mine.body.lessons).toEqual([
      expect.objectContaining({ lessonId: 'blink-led', steps: 2, done: true }),
    ]);
    expect((await server.call('GET', '/v1/assignments')).body).toEqual({ assignments: [] });
  });

  it('lets the 7-day rule clear a free account history but its five newest circuits', async () => {
    // Age everything by 8 days, as if saved a week and a day ago.
    const old = Date.now() - 8 * DAY;
    await db.run(
      sql`UPDATE projects SET updated_at = ${old}, created_at = ${old} WHERE owner_id = ${userId}`,
    );
    await db.run(sql`UPDATE project_versions SET created_at = ${old}`);
    await db.run(sql`UPDATE progress_events SET occurred_at = ${old} WHERE learner_id = ${userId}`);

    // Paid: nothing goes.
    await db
      .update(users)
      .set({ paidUntil: new Date(Date.now() + DAY) })
      .where(eq(users.id, userId));
    await runRetention(db);
    expect((await server.call('GET', '/v1/projects')).body.projects).toHaveLength(1);

    // Free again: progress and the circuit removed by hand go, and the one there is stays (D-171).
    await db.update(users).set({ paidUntil: null }).where(eq(users.id, userId));
    const counts = await runRetention(db);
    expect(counts.projects).toBe(1);
    expect(counts.progressEvents).toBe(3);
    expect((await server.call('GET', '/v1/projects')).body.projects).toHaveLength(1);
    expect((await server.call('GET', '/v1/me/progress')).body.lessons).toHaveLength(0);
    expect(await db.select().from(projectVersions)).toHaveLength(1);
    expect(await db.select().from(projects)).toHaveLength(1);
    expect(await db.select().from(progressEvents)).toHaveLength(0);
    expect((await server.call('GET', '/v1/me')).status).toBe(200);
  });
});
