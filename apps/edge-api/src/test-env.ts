import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getPlatformProxy } from 'wrangler';
import { SignJWT, createLocalJWKSet, exportJWK, generateKeyPair } from 'jose';
import { createApp } from './app';
import { ACCESS_HEADER } from './auth/cloudflare-access';
import { createOffice } from './office-app';

const OFFICE = 'https://office.example';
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
  const access = { ACCESS_TEAM: 'https://team.example', ACCESS_AUD: 'office' };
  const env = { ...proxy.env, OFFICE_ORIGIN: OFFICE, ...access, ...vars } as Env;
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
  const { publicKey, privateKey } = await generateKeyPair('RS256');
  const jwk = { ...(await exportJWK(publicKey)), kid: 'test', alg: 'RS256' };
  const officeApp = createOffice(createLocalJWKSet({ keys: [jwk] }));
  /** A token as Cloudflare Access gives, signed by this run's own key. */
  const accessToken = (
    claims: Record<string, unknown>,
    more: { iss?: string; aud?: string } = {},
  ) =>
    new SignJWT(claims)
      .setProtectedHeader({ alg: 'RS256', kid: 'test' })
      .setIssuer(more.iss ?? access.ACCESS_TEAM)
      .setAudience(more.aud ?? access.ACCESS_AUD)
      .setExpirationTime('5m')
      .sign(privateKey);
  /** Calls the lab office as its owner would, signed in with Cloudflare Access. */
  async function office(
    method: string,
    url: string,
    json?: unknown,
    headers: Record<string, string> = {},
  ) {
    const response = await officeApp.fetch(
      new Request(`${OFFICE}${url}`, {
        method,
        headers: {
          [ACCESS_HEADER]: await accessToken({ email: 'owner@example.com' }),
          ...(json !== undefined ? { 'content-type': 'application/json' } : {}),
          ...(method !== 'GET' ? { origin: OFFICE } : {}),
          ...headers,
        },
        body: json !== undefined ? JSON.stringify(json) : undefined,
      }),
      env,
    );
    const text = await response.text();
    return { status: response.status, body: text ? JSON.parse(text) : null };
  }
  return {
    env,
    call,
    office,
    accessToken,
    signOutLocally: () => (cookie = ''),
    dispose: () => proxy.dispose(),
  };
}
