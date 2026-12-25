import { prehashPassword } from '@banglalab/shared/password';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { database } from '../db/client';
import { compileUse } from '../db/schema';
import { testServer } from '../test-env';

const COMPILER = 'https://compiler.example.test';
const sketch = { board: 'uno', language: 'arduino', source: 'void setup(){} void loop(){}' };
const built = { ok: true, hex: ':00000001FF', flashBytes: 444, ramBytes: 9 };

/** Compiling through a pretend compiler (D-154): nothing here leaves the machine. */
describe('compiling a student’s own program', () => {
  let server: Awaited<ReturnType<typeof testServer>>;
  /** Calls that reached the pretend compiler. */
  let compiled: { secret: string | null; body: Record<string, unknown> }[] = [];
  let answer: () => Response | Promise<Response> = () => Response.json(built);
  const realFetch = globalThis.fetch;

  beforeAll(async () => {
    server = await testServer({
      PASSWORD_ROUNDS: '10000',
      COMPILE_URL: `${COMPILER}/`,
      COMPILE_SECRET: 'the-door-secret',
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
      if (url === `${COMPILER}/compile`) {
        compiled.push({
          secret: new Headers(init!.headers).get('x-compile-secret'),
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
    await database(server.env.DB).delete(compileUse);
  });

  it('passes the program on, with the secret for the compiler’s door, and says nothing of who asked', async () => {
    const files = [{ name: 'led.h', content: '#define LED 13' }];
    const first = await server.call('POST', '/v1/compile', { ...sketch, files });
    expect(first).toMatchObject({ status: 200, body: built });
    expect((await server.call('POST', '/v1/compile', sketch)).status).toBe(200);
    expect(compiled).toEqual([
      { secret: 'the-door-secret', body: { ...sketch, files } },
      { secret: 'the-door-secret', body: sketch },
    ]);
  });

  it('takes ten a minute and 200 a day from one account', async () => {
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
    expect(compiled).toHaveLength(10);
  });

  it('says what is wrong when the compiler is busy, broken or out of reach', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    for (const [reply, status, error] of [
      [() => Response.json({ error: 'busy' }, { status: 503 }), 503, 'compiler-busy'],
      [() => Response.json({ error: 'bad name' }, { status: 400 }), 400, 'bad-request'],
      [() => new Response(null, { status: 502 }), 503, 'compiler-unavailable'],
      [() => new Response('no', { status: 404 }), 502, 'compiler-error'],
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
    expect(await server.call('POST', '/v1/compile', sketch)).toMatchObject({
      status: 401,
      body: { error: 'signed-out' },
    });
    expect(compiled).toEqual([]);
  });
});
