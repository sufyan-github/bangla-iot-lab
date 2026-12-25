import { Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { Type } from 'typebox';
import { requireUser } from '../auth/access';
import { addCompileTime, takeCompile } from '../compile/allowance';
import { identityToken } from '../compile/google';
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
 * compiler (apps/compile-worker, on Google Cloud Run). This server compiles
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
      const { url, key } = config.compiler;
      // Over the internet only with a key: without one Google would refuse the call anyway.
      const local = /^http:\/\/(127\.0\.0\.1|localhost):/.test(url);
      if (!url || (!local && !key)) return c.json({ error: 'compiler-unavailable' }, 503);

      const refused = await takeCompile(db, who.userId, config.compiler.monthSeconds, Date.now());
      if (refused) return c.json({ error: refused }, refused === 'compile-month-limit' ? 503 : 429);

      const began = Date.now();
      let response: Response;
      try {
        response = await fetch(`${url}/compile`, {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            ...(local ? {} : { authorization: `Bearer ${await identityToken(key, url)}` }),
          },
          body: JSON.stringify(input),
          signal: AbortSignal.timeout(45_000),
        });
      } catch (error) {
        console.error('compiler unreachable', error instanceof Error ? error.message : 'unknown');
        return c.json({ error: 'compiler-unavailable' }, 503);
      } finally {
        await addCompileTime(db, Date.now() - began, began);
      }
      // A file name the compiler does not allow, say: the student's to put right.
      if (response.status === 400) return c.json({ error: 'bad-request' }, 400);
      // All its containers are at work (Cloud Run says 429), or its queue is full.
      if (response.status === 429 || response.status === 503) {
        return c.json({ error: 'compiler-busy' }, 503, { 'retry-after': '5' });
      }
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
