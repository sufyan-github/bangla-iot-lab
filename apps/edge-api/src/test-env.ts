import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getPlatformProxy } from 'wrangler';
import { createApp } from './app';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));

/**
 * A fresh, empty D1 database in Cloudflare's local runtime, with every
 * migration applied, and the server to call with requests. Nothing is kept
 * between test files.
 */
export async function testServer(vars: Partial<Record<string, string>> = {}) {
  const proxy = await getPlatformProxy<Env>({
    configPath: path.join(root, 'wrangler.jsonc'),
    persist: false,
  });
  const env = { ...proxy.env, ...vars } as Env;
  for (const file of readdirSync(path.join(root, 'migrations'))
    .filter((f) => f.endsWith('.sql'))
    .sort()) {
    const statements = readFileSync(path.join(root, 'migrations', file), 'utf8')
      .split('--> statement-breakpoint')
      .map((s) => s.trim())
      .filter(Boolean);
    for (const statement of statements) await env.DB.prepare(statement).run();
  }
  const app = createApp();
  let cookie = '';
  /** Calls the server as the lab's pages would, keeping the session cookie. */
  async function call(
    method: string,
    url: string,
    json?: unknown,
    headers: Record<string, string> = {},
  ) {
    const response = await app.fetch(
      new Request(`http://localhost:4001${url}`, {
        method,
        headers: {
          ...(json !== undefined ? { 'content-type': 'application/json' } : {}),
          ...(method !== 'GET' ? { origin: env.WEB_ORIGIN } : {}),
          ...(cookie ? { cookie } : {}),
          ...headers,
        },
        body: json !== undefined ? JSON.stringify(json) : undefined,
      }),
      env,
    );
    const set = response.headers.get('set-cookie');
    if (set) {
      const [pair] = set.split(';');
      cookie = pair!.endsWith('=') ? '' : pair!;
    }
    const text = await response.text();
    return { status: response.status, body: text ? JSON.parse(text) : null, setCookie: set };
  }
  return {
    env,
    call,
    signOutLocally: () => (cookie = ''),
    dispose: () => proxy.dispose(),
  };
}
