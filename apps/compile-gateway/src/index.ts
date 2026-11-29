import { Container, getContainer, getRandom } from '@cloudflare/containers';

/**
 * The compile worker as a Cloudflare Container (D-124), started when a job
 * arrives and put to sleep when there are none. It may not reach the
 * internet: a sketch has no business there, and the worker needs nothing
 * from it.
 */
export class CompileContainer extends Container {
  override defaultPort = 4100;
  override sleepAfter = '5m';
  override enableInternet = false;
}

interface Env {
  COMPILE: DurableObjectNamespace<CompileContainer>;
  /** Shared with the API, which sends it with every request. */
  COMPILE_SECRET?: string;
  ISOLATION?: string;
  POOL_SIZE?: string;
}

/** Larger than any request the worker accepts: a sketch and its files, at most 64 KiB each. */
const MAX_BODY_BYTES = 256 * 1024;

const refuse = (status: number, error?: string) =>
  error ? Response.json({ error }, { status }) : new Response(null, { status });

/** Compares secrets in a time that does not depend on where they differ. */
function sameSecret(given: string, expected: string): boolean {
  const encoder = new TextEncoder();
  const a = encoder.encode(given);
  const b = encoder.encode(expected);
  return a.byteLength === b.byteLength && crypto.subtle.timingSafeEqual(a, b);
}

/**
 * Whose container a job goes to. "student" isolation gives each student their
 * own, named by the hash the API sends (never who they are); "pool" spreads
 * jobs over a few shared ones.
 */
async function containerFor(request: Request, env: Env) {
  if (env.ISOLATION === 'pool') return getRandom(env.COMPILE, Number(env.POOL_SIZE ?? 3));
  const owner = (request.headers.get('x-compile-for') ?? '')
    .replace(/[^0-9a-z]/gi, '')
    .slice(0, 64);
  return getContainer(env.COMPILE, `student-${owner || 'guest'}`);
}

export default {
  async fetch(request, env): Promise<Response> {
    if (!env.COMPILE_SECRET) return refuse(503, 'compiler-unavailable');
    // Anything without the secret is answered as if nothing were here.
    if (!sameSecret(request.headers.get('x-compile-secret') ?? '', env.COMPILE_SECRET)) {
      return refuse(404);
    }
    const { pathname } = new URL(request.url);
    const compile = request.method === 'POST' && pathname === '/compile';
    if (!compile && !(request.method === 'GET' && pathname === '/health')) return refuse(404);

    let body: ArrayBuffer | undefined;
    if (compile) {
      if (Number(request.headers.get('content-length') ?? 0) > MAX_BODY_BYTES) {
        return refuse(413, 'too-large');
      }
      body = await request.arrayBuffer();
      if (body.byteLength > MAX_BODY_BYTES) return refuse(413, 'too-large');
    }

    // Only what the worker needs goes on: no cookies, no secret, no address.
    const forwarded = new Request(`http://compile-worker${pathname}`, {
      method: request.method,
      headers: compile ? { 'content-type': 'application/json' } : {},
      body,
    });
    try {
      const container = await containerFor(request, env);
      return await container.fetch(forwarded);
    } catch {
      // No container could be started (all are busy, or the image is broken): try again soon.
      return refuse(503, 'compiler-unavailable');
    }
  },
} satisfies ExportedHandler<Env>;
