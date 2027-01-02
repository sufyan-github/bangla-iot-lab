import { prehashPassword } from '@banglalab/shared/password';
import { eq, sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { database } from '../db/client';
import { projects, shares, users } from '../db/schema';
import { cleanAccounts, runRetention } from '../retention';
import { testServer } from '../test-env';

const DAY = 24 * 60 * 60 * 1000;
const ph = (password: string, identifier: string) => prehashPassword(password, identifier, 1000);
const doc = (name: string, extra: Record<string, unknown> = {}) => ({
  name,
  circuit: { schemaVersion: 2, components: [], wires: [] },
  programs: {},
  ...extra,
});

describe('links to circuits, on D1 (D-171)', () => {
  let server: Awaited<ReturnType<typeof testServer>>;
  let db: ReturnType<typeof database>;
  const call = (method: string, url: string, json?: unknown) => server.call(method, url, json);

  async function person(name: string): Promise<string> {
    server.signOutLocally();
    const email = `${name}@example.com`;
    await call('POST', '/v1/auth/register', {
      email,
      password: await ph('a long enough password', email),
      displayName: name,
      adult: true,
    });
    const mail = await call('GET', `/v1/dev/mail?to=${email}`);
    const token = mail.body.messages.at(-1).text.match(/#([A-Za-z0-9_-]{20,})/)[1];
    await call('POST', '/v1/auth/verify-email', { token });
    return (await db.select({ id: users.id }).from(users).where(eq(users.email, email)))[0]!.id;
  }
  const save = async (name: string) =>
    (await call('POST', '/v1/projects', { document: doc(name) })).body.id as string;
  const share = (id: string, name: string, copy = true, by = false) =>
    call('POST', `/v1/projects/${id}/share`, { document: doc(name), copy, name: by });

  beforeAll(async () => {
    server = await testServer({ PASSWORD_ROUNDS: '10000' });
    db = database(server.env.DB);
  });
  afterAll(() => server.dispose());

  it('shows the circuit as it was when shared, to someone with no account', async () => {
    await person('nila');
    const id = await save('রাতের বাতি');
    expect((await call('GET', `/v1/projects/${id}/share`)).body).toEqual({ share: null });
    const made = await call('POST', `/v1/projects/${id}/share`, {
      document: doc('রাতের বাতি', { observations: { columns: ['private'] } }),
      copy: true,
      name: false,
    });
    expect(made.status).toBe(201);
    const { code } = made.body.share;
    expect(code).toMatch(/^[2-9A-HJKMNP-Z]{8}$/);
    // Work goes on in the circuit: the link does not show it until it is shared again.
    await call('POST', '/v1/projects', { id, document: doc('অর্ধেক কাজ') });

    server.signOutLocally();
    const seen = await call('GET', `/v1/shared/${code.toLowerCase()}`);
    expect(seen.status).toBe(200);
    expect(seen.body).toMatchObject({ copy: true, by: null, document: { name: 'রাতের বাতি' } });
    expect(seen.body.document.observations).toBeUndefined();
    expect((await call('GET', '/v1/shared/22222222')).body).toEqual({ error: 'no-such-link' });
    expect((await call('GET', '/v1/shared/..%2F..')).status).toBe(404);
  });

  it('keeps one link, changes what it shows, and closes it for good', async () => {
    await person('ratul');
    const id = await save('one');
    const first = (await share(id, 'one')).body.share;
    const again = await share(id, 'two', false, true);
    expect(again.status).toBe(200);
    expect(again.body.share).toMatchObject({ code: first.code, copy: false, name: true });
    expect((await call('GET', `/v1/shared/${first.code}`)).body).toMatchObject({
      by: 'ratul',
      copy: false,
      document: { name: 'two' },
    });
    await call('POST', `/v1/projects/${id}/share/close`, {});
    expect((await call('GET', `/v1/shared/${first.code}`)).body).toEqual({ error: 'link-closed' });
    // What it showed is gone from the database too.
    const [row] = await db.select().from(shares).where(eq(shares.code, first.code));
    expect(row!.document).toEqual({});
    const next = (await share(id, 'three')).body.share;
    expect(next.code).not.toBe(first.code);
  });

  it('is for its maker alone to share or close', async () => {
    await person('maker');
    const id = await save('mine');
    const { code } = (await share(id, 'mine')).body.share;
    await person('other');
    expect((await share(id, 'taken')).status).toBe(404);
    expect((await call('POST', `/v1/projects/${id}/share/close`, {})).status).toBe(404);
    expect((await call('GET', `/v1/projects/${id}/share`)).status).toBe(404);
    server.signOutLocally();
    expect((await share(id, 'taken')).status).toBe(401);
    expect((await call('GET', `/v1/shared/${code}`)).body.document.name).toBe('mine');
  });

  it('never shows a learner by name', async () => {
    const userId = await person('child');
    await db.run(
      sql`UPDATE users SET kind = 'learner', email = NULL, username = 'child1' WHERE id = ${userId}`,
    );
    const id = await save('learner');
    const made = (await share(id, 'learner', true, true)).body.share;
    expect(made.name).toBe(false);
    expect((await call('GET', `/v1/shared/${made.code}`)).body.by).toBeNull();
  });

  it('stops with its circuit and with its maker’s account', async () => {
    const userId = await person('leaver');
    const gone = await save('gone');
    const kept = await save('kept');
    const a = (await share(gone, 'gone')).body.share.code;
    const b = (await share(kept, 'kept')).body.share.code;
    await call('POST', `/v1/projects/${gone}/remove`, {});
    expect((await call('GET', `/v1/shared/${a}`)).body).toEqual({ error: 'link-closed' });
    await db.run(sql`UPDATE users SET suspended_at = ${Date.now()} WHERE id = ${userId}`);
    expect((await call('GET', `/v1/shared/${b}`)).body).toEqual({ error: 'link-closed' });
    // Closed a month ago: the cleaning takes the circuits, and the links with them.
    await db.run(
      sql`UPDATE users SET suspended_at = NULL, deactivated_at = ${Date.now() - 40 * DAY} WHERE id = ${userId}`,
    );
    await cleanAccounts(db);
    expect(await db.select().from(shares).where(eq(shares.code, b))).toHaveLength(0);
  });

  it('keeps a free account five circuits, those with a link first (D-171)', async () => {
    const userId = await person('busy');
    const made: string[] = [];
    for (let n = 1; n <= 8; n++) {
      const id = await save(`c${n}`);
      made.push(id);
      // Saved in this order, all more than a week ago.
      await db.run(
        sql`UPDATE projects SET updated_at = ${Date.now() - (20 - n) * DAY} WHERE id = ${id}`,
      );
    }
    const { code } = (await share(made[0]!, 'c1')).body.share;
    const closed = made[1]!;
    await share(closed, 'c2');
    await call('POST', `/v1/projects/${closed}/share/close`, {});
    await runRetention(db);
    const left = await db.select().from(projects).where(eq(projects.ownerId, userId));
    expect(left.map((p) => p.title).sort()).toEqual(['c1', 'c5', 'c6', 'c7', 'c8']);
    expect((await call('GET', `/v1/shared/${code}`)).status).toBe(200);
    // Run again, nothing more goes.
    expect((await runRetention(db)).projects).toBe(0);
  });
});
