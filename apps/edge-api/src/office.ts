import { createOffice, ownerAt } from './office-app';

const server = createOffice();

/** The office's pages may load only what is its own, and no page may hold them in a frame. */
const PAGE_HEADERS = {
  'content-security-policy':
    "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'",
  'referrer-policy': 'no-referrer',
  'x-content-type-options': 'nosniff',
  'x-robots-tag': 'noindex, nofollow',
  'cache-control': 'no-store',
};

const SHUT = `<!doctype html><html lang="bn"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>বন্ধ</title>
<body style="font:16px/1.7 system-ui,sans-serif;max-width:28rem;margin:20vh auto;padding:0 1rem;text-align:center">
<h1 style="font-size:1.3rem">এখানে ঢোকা যাবে না</h1><p>এই পাতা সবার জন্য নয়।</p><p><a href="/cdn-cgi/access/logout">অন্য ইমেইলে ঢুকুন</a></p></body></html>`;

/**
 * The lab office (D-175): a Worker of its own, at its own address, behind
 * Cloudflare Access. The lab's site has no page, link or route to it. Every
 * request is checked here as well, the page's own files too.
 */
export default {
  async fetch(request, env, ctx) {
    if (new URL(request.url).pathname.startsWith('/v1/')) return server.fetch(request, env, ctx);
    const owner = await ownerAt(request, env);
    if (!owner) {
      return new Response(SHUT, {
        status: 403,
        headers: { ...PAGE_HEADERS, 'content-type': 'text/html; charset=utf-8' },
      });
    }
    const response = await env.ASSETS.fetch(request);
    const headers = new Headers(response.headers);
    for (const [name, value] of Object.entries(PAGE_HEADERS)) headers.set(name, value);
    return new Response(response.body, { status: response.status, headers });
  },
} satisfies ExportedHandler<Env>;
