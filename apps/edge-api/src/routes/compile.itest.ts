import { prehashPassword } from '@banglalab/shared/password';
import { eq } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { database } from '../db/client';
import { compileMonths, compileUse } from '../db/schema';
import { testServer } from '../test-env';

const COMPILER = 'https://compiler.example.test';
const sketch = { board: 'uno', language: 'arduino', source: 'void setup(){} void loop(){}' };
const built = { ok: true, hex: ':00000001FF', flashBytes: 444, ramBytes: 9 };

/** Compiling through a pretend Google (D-154): nothing here leaves the machine. */
describe('compiling a student’s own program', () => {
  let server: Awaited<ReturnType<typeof testServer>>;
  let keys: CryptoKeyPair;
  /** Calls that reached the pretend compiler, and tokens Google was asked for. */
  let compiled: { authorization: string | null; body: Record<string, unknown> }[] = [];
  let tokens = 0;
  let answer: () => Response | Promise<Response> = () => Response.json(built);
  const realFetch = globalThis.fetch;

  beforeAll(async () => {
    keys = (await crypto.subtle.generateKey(
      {
        name: 'RSASSA-PKCS1-v1_5',
        modulusLength: 2048,
        publicExponent: new Uint8Array([1, 0, 1]),
        hash: 'SHA-256',
      },
      true,
      ['sign', 'verify'],
    )) as CryptoKeyPair;
    const der = Buffer.from(
      (await crypto.subtle.exportKey('pkcs8', keys.privateKey)) as ArrayBuffer,
    );
    server = await testServer({
      PASSWORD_ROUNDS: '10000',
      COMPILE_URL: `${COMPILER}/`,
      COMPILE_KEY: JSON.stringify({
        client_email: 'lab@example.test',
        private_key: `-----BEGIN PRIVATE KEY-----\n${der.toString('base64')}\n-----END PRIVATE KEY-----\n`,
      }),
      COMPILE_MONTH_SECONDS: '100',
    });
    const email = 'compiler@example.com';
    await server.call('POST', '/v1/auth/register', {
      email,
      password: await prehashPassword('a long enough password', email, 1000),
      displayName: 'C',
      adult: true,
    });
    const mail = await server.call('GET', `/v1/dev/mail?to=${email}`);
    const token = /#([\w-]{20,})/.exec(mail.body.messages.at(-1).text)![1]!;
    await server.call('POST', '/v1/auth/verify-email', { token });
  });
  afterAll(() => server.dispose());

  beforeEach(() => {
    vi.stubGlobal('fetch', async (input: string | URL | Request, init?: RequestInit) => {
      const url = String(input instanceof Request ? input.url : input);
      if (url === 'https://oauth2.googleapis.com/token') {
        tokens++;
        const assertion = new URLSearchParams(String(init!.body)).get('assertion')!;
        const [head, claims, signature] = assertion.split('.') as [string, string, string];
        expect(
          await crypto.subtle.verify(
            'RSASSA-PKCS1-v1_5',
            keys.publicKey,
            Buffer.from(signature, 'base64url'),
            Buffer.from(`${head}.${claims}`),
          ),
        ).toBe(true);
        expect(JSON.parse(Buffer.from(claims, 'base64url').toString())).toMatchObject({
          iss: 'lab@example.test',
          target_audience: COMPILER,
        });
        return Response.json({ id_token: 'an-identity' });
      }
      if (url === `${COMPILER}/compile`) {
        compiled.push({
          authorization: new Headers(init!.headers).get('authorization'),
          body: JSON.parse(String(init!.body)),
        });
        return answer();
      }
      return realFetch(input as Request, init);
    });
  });
  afterEach(async () => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    compiled = [];
    answer = () => Response.json(built);
    const db = database(server.env.DB);
    await db.delete(compileUse);
    await db.delete(compileMonths);
  });

  it('passes the program on, with Google’s token asked for once, and says nothing of who asked', async () => {
    const files = [{ name: 'led.h', content: '#define LED 13' }];
    const first = await server.call('POST', '/v1/compile', { ...sketch, files });
    expect(first).toMatchObject({ status: 200, body: built });
    expect((await server.call('POST', '/v1/compile', sketch)).status).toBe(200);
    expect(compiled).toEqual([
      { authorization: 'Bearer an-identity', body: { ...sketch, files } },
      { authorization: 'Bearer an-identity', body: sketch },
    ]);
    expect(tokens).toBe(1);
    const [month] = await database(server.env.DB).select().from(compileMonths);
    expect(month).toMatchObject({ jobs: 2 });
    expect(month!.ms).toBeGreaterThanOrEqual(200);
  });

  it('takes ten a minute from one account, and stops the whole lab at the month’s limit', async () => {
    vi.spyOn(Date, 'now').mockReturnValue(Date.now());
    for (let i = 0; i < 10; i++) {
      expect((await server.call('POST', '/v1/compile', sketch)).status).toBe(200);
    }
    expect(await server.call('POST', '/v1/compile', sketch)).toMatchObject({
      status: 429,
      body: { error: 'too-many-tries' },
    });
    const db = database(server.env.DB);
    await db.update(compileUse).set({ jobs: 200, minute: 0 });
    expect((await server.call('POST', '/v1/compile', sketch)).body.error).toBe('compile-day-limit');
    await db.update(compileMonths).set({ ms: 100_000 });
    expect(await server.call('POST', '/v1/compile', sketch)).toMatchObject({
      status: 503,
      body: { error: 'compile-month-limit' },
    });
    expect(compiled).toHaveLength(10);
    expect(await db.select().from(compileMonths).where(eq(compileMonths.jobs, 10))).toHaveLength(1);
  });

  it('says what is wrong when the compiler is busy, broken or out of reach', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    for (const [reply, status, error] of [
      [() => new Response('Rate exceeded.', { status: 429 }), 503, 'compiler-busy'],
      [() => Response.json({ error: 'busy' }, { status: 503 }), 503, 'compiler-busy'],
      [() => Response.json({ error: 'bad name' }, { status: 400 }), 400, 'bad-request'],
      [() => new Response('no', { status: 403 }), 502, 'compiler-error'],
      [() => Promise.reject(new TypeError('no route')), 503, 'compiler-unavailable'],
    ] as const) {
      answer = reply;
      expect(await server.call('POST', '/v1/compile', sketch)).toMatchObject({
        status,
        body: { error },
      });
    }
  });

  it('refuses what the compiler does not do, and anyone not signed in, without calling it', async () => {
    const esp32 = { ...sketch, board: 'esp32' };
    expect(
      (await server.call('POST', '/v1/compile', { ...esp32, engine: 'emulator' })).body.error,
    ).toBe('engine-unavailable');
    expect((await server.call('POST', '/v1/compile', { ...sketch, admin: true })).status).toBe(400);
    await server.call('POST', '/v1/auth/sign-out');
    expect((await server.call('POST', '/v1/compile', sketch)).status).toBe(401);
    expect(compiled).toEqual([]);
  });
});
