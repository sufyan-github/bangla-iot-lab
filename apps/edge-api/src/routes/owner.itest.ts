import { prehashPassword } from '@banglalab/shared/password';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { database } from '../db/client';
import { users } from '../db/schema';
import { testServer } from '../test-env';

const ph = (password: string, identifier: string) => prehashPassword(password, identifier, 1000);

describe('the lab office on D1', () => {
  let server: Awaited<ReturnType<typeof testServer>>;
  beforeAll(async () => {
    server = await testServer({ PASSWORD_ROUNDS: '10000', SCHOOLS: 'open' });
    const db = database(server.env.DB);
    await server.call('POST', '/v1/auth/sign-up', {
      email: 'teacher@example.com',
      password: await ph('a long enough password', 'teacher@example.com'),
      displayName: 'Teacher',
      schoolName: 'Rajshahi Test School',
    });
    await server.call('POST', '/v1/auth/register', {
      email: 'owner@example.com',
      password: await ph('a long enough password', 'owner@example.com'),
      displayName: 'Owner',
      adult: true,
    });
    await db
      .update(users)
      .set({ emailVerifiedAt: new Date(), platformRole: 'platform_admin' })
      .where(eq(users.email, 'owner@example.com'));
    await db
      .update(users)
      .set({ emailVerifiedAt: new Date(), paidUntil: new Date(Date.now() + 86_400_000) })
      .where(eq(users.email, 'teacher@example.com'));
    await server.call('POST', '/v1/auth/sign-in', {
      identifier: 'owner@example.com',
      password: await ph('a long enough password', 'owner@example.com'),
    });
  });
  afterAll(() => server.dispose());

  it('counts schools and people, paid ones too', async () => {
    const overview = await server.office('GET', '/v1/owner/overview');
    expect(overview.body.schools).toMatchObject({ pending: 1, active: 0 });
    expect(overview.body.people).toMatchObject({ staff: 1, adults: 1, paid: 1, newThisWeek: 2 });
  });

  it('lists and searches schools and people, and approves a school', async () => {
    const list = await server.office('GET', '/v1/owner/schools?q=rajshahi');
    expect(list.body.schools).toHaveLength(1);
    expect(list.body.schools[0]).toMatchObject({ status: 'pending', teachers: 1 });
    const id = list.body.schools[0].id;
    expect((await server.office('POST', `/v1/owner/schools/${id}/activate`)).status).toBe(200);
    const paid = await server.office('GET', '/v1/owner/people?kind=paid');
    expect(paid.body.people.map((p: { displayName: string }) => p.displayName)).toEqual([
      'Teacher',
    ]);
    expect(paid.body.people[0]).toMatchObject({ account: 'staff', emailVerified: true });
  });

  it('suspends a person but never the owner, and shows what was done', async () => {
    const people = await server.office('GET', '/v1/owner/people');
    const byName = (n: string) =>
      people.body.people.find((p: { displayName: string }) => p.displayName === n).id;
    expect(
      (await server.office('POST', `/v1/owner/people/${byName('Owner')}/suspend`)).body,
    ).toEqual({
      error: 'protected-account',
    });
    expect(
      (await server.office('POST', `/v1/owner/people/${byName('Teacher')}/suspend`)).status,
    ).toBe(200);
    const activity = await server.office('GET', '/v1/owner/activity');
    expect(activity.body.entries[0]).toMatchObject({ action: 'owner.suspend', actor: 'Owner' });
  });
});
