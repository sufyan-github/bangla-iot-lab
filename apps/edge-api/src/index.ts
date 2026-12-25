import { createApp } from './app';
import { database } from './db/client';
import { cleanAccounts, runRetention } from './retention';

const app = createApp();

/**
 * The lab office (apps/admin, built into the lab's files under /admin/): a
 * file when one is asked for, and the office's own page for any other address
 * under /admin, so it opens at any of its addresses. Without this, the lab's
 * own page would answer, as it does for every other unknown address.
 */
async function admin(request: Request, env: Env): Promise<Response> {
  const url = new URL(request.url);
  // Opened at another address of the lab: on to its own, where the session is (D-159).
  if (env.WEB_ORIGIN.startsWith('https://') && url.origin !== env.WEB_ORIGIN) {
    return Response.redirect(env.WEB_ORIGIN + url.pathname + url.search, 302);
  }
  if (url.pathname === '/admin') return Response.redirect(new URL('/admin/', url).toString(), 301);
  const isFile = /\.[a-z0-9]+$/i.test(url.pathname);
  const response = await env.ASSETS.fetch(
    // The office's page by its folder's address: asking for /admin/index.html itself
    // would be answered with a redirect to /admin/.
    isFile ? request : new Request(new URL('/admin/', url), request),
  );
  const headers = new Headers(response.headers);
  // The office is for the owner alone: never kept by shared caches, never indexed.
  headers.set('x-robots-tag', 'noindex');
  if (!isFile) headers.set('cache-control', 'no-store');
  return new Response(response.body, { status: response.status, headers });
}

export default {
  fetch(request, env, ctx) {
    const { pathname } = new URL(request.url);
    if (pathname === '/admin' || pathname.startsWith('/admin/')) return admin(request, env);
    return app.fetch(request, env, ctx);
  },
  /** Once a day (wrangler.jsonc): the 7-day rule (D-146), then closed accounts (D-156). */
  async scheduled(_controller, env, ctx) {
    const db = database(env.DB);
    ctx.waitUntil(runRetention(db).then((counts) => console.log('retention', counts)));
    ctx.waitUntil(cleanAccounts(db).then((counts) => console.log('accounts', counts)));
  },
} satisfies ExportedHandler<Env>;
