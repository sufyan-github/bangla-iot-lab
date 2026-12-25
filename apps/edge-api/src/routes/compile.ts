import { Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { Type } from 'typebox';
import { requireUser } from '../auth/access';
import { takeCompile } from '../compile/allowance';
import type { AppEnv } from '../context';
import { body } from '../validate';

const MAX_SOURCE = 64 * 1024;

/** A sketch as the lab sends it. The compiler checks the file names and their total size. */
const CompileBody = Type.Object(
  {
    board: Type.Union([Type.Literal('uno'), Type.Literal('esp32')]),
    language: Type.Literal('arduino'),
    engine: Type.Optional(Type.Union([Type.Literal('library'), Type.Literal('emulator')])),
    source: Type.String({ minLength: 1, maxLength: MAX_SOURCE }),
    files: Type.Optional(
      Type.Array(
        Type.Object(
          {
            name: Type.String({ minLength: 3, maxLength: 44 }),
            content: Type.String({ maxLength: MAX_SOURCE }),
          },
          { additionalProperties: false },
        ),
        { maxItems: 16 },
      ),
    ),
  },
  { additionalProperties: false },
);

/**
 * POST /v1/compile (D-154): a signed-in person's own program, passed to the
 * compiler (apps/compile-worker, on a small server of its own). This one compiles
 * nothing. The compiler is told nothing about who asks.
 */
export function compileRoutes() {
  const app = new Hono<AppEnv>();
  app.post(
    '/compile',
    bodyLimit({ maxSize: 256 * 1024, onError: (c) => c.json({ error: 'too-large' }, 413) }),
    async (c) => {
      const who = await requireUser(c);
      const input = await body(c, CompileBody);
      if (input.board === 'uno' && input.engine) return c.json({ error: 'bad-request' }, 400);
      // The chip emulator needs a toolchain of 1.3 GB that the compiler does not carry (D-124).
      if (input.engine === 'emulator') return c.json({ error: 'engine-unavailable' }, 501);

      const { db, config } = c.var;
      const { url, secret } = config.compiler;
      // Over the internet only encrypted and with the secret its door asks for.
      const local = /^http:\/\/(127\.0\.0\.1|localhost):/.test(url);
      if (!local && !(url.startsWith('https://') && secret)) {
        return c.json({ error: 'compiler-unavailable' }, 503);
      }

      const refused = await takeCompile(db, who.userId, Date.now());
      if (refused) return c.json({ error: refused }, 429);

      let response: Response;
      try {
        response = await fetch(`${url}/compile`, {
          method: 'POST',
          headers: { 'content-type': 'application/json', 'x-compile-secret': secret },
          body: JSON.stringify(input),
          signal: AbortSignal.timeout(45_000),
        });
      } catch (error) {
        console.error('compiler unreachable', error instanceof Error ? error.message : 'unknown');
        return c.json({ error: 'compiler-unavailable' }, 503);
      }
      // A file name the compiler does not allow, say: the student's to put right.
      if (response.status === 400) return c.json({ error: 'bad-request' }, 400);
      // Its queue is full.
      if (response.status === 503) {
        return c.json({ error: 'compiler-busy' }, 503, { 'retry-after': '5' });
      }
      // Its door answers, but nothing behind it: starting again, say.
      if (response.status === 502) return c.json({ error: 'compiler-unavailable' }, 503);
      if (!response.ok) {
        console.error('compiler error', response.status);
        return c.json({ error: 'compiler-error' }, 502);
      }
      // Passed on unread: reading a built program would be this server's CPU time.
      return new Response(response.body, {
        headers: { 'content-type': 'application/json', 'cache-control': 'no-store' },
      });
    },
  );
  return app;
}
