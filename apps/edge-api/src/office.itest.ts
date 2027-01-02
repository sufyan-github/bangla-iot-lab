import { prehashPassword } from '@banglalab/shared/password';
import { eq } from 'drizzle-orm';
import { SignJWT, generateKeyPair } from 'jose';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ACCESS_HEADER } from './auth/cloudflare-access';
import { database } from './db/client';
import { users } from './db/schema';
import { testServer } from './test-env';

/** The office's door (D-175): Cloudflare Access's word, checked, and the lab's own. */
describe('the door of the lab office', () => {
  let server: Awaited<ReturnType<typeof testServer>>;
  let db: ReturnType<typeof database>;
  const register = async (email: string) => {
    server.signOutLocally();
    await server.call('POST', '/v1/auth/register', {
      email,
      password: await prehashPassword('a long enough password', email, 1000),
      displayName: email.split('@')[0],
      adult: true,
    });
    await db.update(users).set({ emailVerifiedAt: new Date() }).where(eq(users.email, email));
  };
  const at = async (token: string) =>
    (await server.office('GET', '/v1/owner/overview', undefined, { [ACCESS_HEADER]: token }))
      .status;

  beforeAll(async () => {
    server = await testServer({ PASSWORD_ROUNDS: '10000' });
    db = database(server.env.DB);
    await register('owner@example.com');
    await register('friend@example.com');
    await db
      .update(users)
      .set({ platformRole: 'platform_admin' })
      .where(eq(users.email, 'owner@example.com'));
  });
  afterAll(() => server.dispose());

  it('opens for the owner, and says who it is', async () => {
    expect(await at(await server.accessToken({ email: 'Owner@Example.com' }))).toBe(200);
    expect((await server.office('GET', '/v1/me')).body).toEqual({
      owner: { name: 'owner', email: 'owner@example.com' },
      lab: 'http://localhost:4001',
    });
  });

  it('stays shut without a token, or with one that is not right', async () => {
    const other = await generateKeyPair('RS256');
    const forged = await new SignJWT({ email: 'owner@example.com' })
      .setProtectedHeader({ alg: 'RS256', kid: 'test' })
      .setIssuer('https://team.example')
      .setAudience('office')
      .setExpirationTime('5m')
      .sign(other.privateKey);
    const unsigned = `${btoa('{"alg":"none"}')}.${btoa(
      JSON.stringify({ email: 'owner@example.com', iss: 'https://team.example', aud: 'office' }),
    )}.`.replaceAll('=', '');
    for (const token of [
      '',
      'nonsense',
      forged,
      unsigned,
      await server.accessToken({ email: 'owner@example.com' }, { aud: 'another-app' }),
      await server.accessToken({ email: 'owner@example.com' }, { iss: 'https://other.example' }),
      // Let in by Access, and not the lab's owner; or a service, which is no one.
      await server.accessToken({ email: 'friend@example.com' }),
      await server.accessToken({ email: 'stranger@example.com' }),
      await server.accessToken({ common_name: 'a-service' }),
    ]) {
      expect(await at(token)).toBe(403);
    }
  });

  it('shuts for an owner who is suspended', async () => {
    const set = (suspendedAt: Date | null) =>
      db.update(users).set({ suspendedAt }).where(eq(users.email, 'owner@example.com'));
    await set(new Date());
    expect((await server.office('GET', '/v1/owner/overview')).status).toBe(403);
    await set(null);
    expect((await server.office('GET', '/v1/owner/overview')).status).toBe(200);
  });

  it('lets in no one while its settings are missing', async () => {
    for (const missing of ['ACCESS_TEAM', 'ACCESS_AUD'] as const) {
      const shut = await testServer({ [missing]: '' });
      const answer = await shut.office('GET', '/v1/owner/overview');
      expect(answer).toEqual({ status: 403, body: { error: 'owners-only' } });
      await shut.dispose();
    }
  });

  it('takes changes only from its own page', async () => {
    const [friend] = await db.select().from(users).where(eq(users.email, 'friend@example.com'));
    const suspend = (origin: string) =>
      server.office('POST', `/v1/owner/people/${friend!.id}/suspend`, {}, { origin });
    for (const origin of ['http://localhost:4001', 'https://evil.example', '']) {
      expect((await suspend(origin)).body).toEqual({ error: 'wrong-origin' });
    }
    expect((await suspend('https://office.example')).status).toBe(200);
  });

  it('is nowhere on the lab’s own server, even for its owner signed in there', async () => {
    server.signOutLocally();
    const email = 'owner@example.com';
    await server.call('POST', '/v1/auth/sign-in', {
      identifier: email,
      password: await prehashPassword('a long enough password', email, 1000),
    });
    const me = await server.call('GET', '/v1/me');
    expect(me.status).toBe(200);
    expect(JSON.stringify(me.body)).not.toContain('platform');
    const token = { [ACCESS_HEADER]: await server.accessToken({ email }) };
    for (const path of ['overview', 'schools', 'people', 'activity', 'payments', 'usage']) {
      expect((await server.call('GET', `/v1/owner/${path}`, undefined, token)).status).toBe(404);
    }
  });
});
