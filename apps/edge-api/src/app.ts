import { Hono } from 'hono';
import { HTTPException } from 'hono/http-exception';
import { loadConfig, type Config } from './config';
import type { AppEnv } from './context';
import { database } from './db/client';
import { devMail } from './db/schema';
import { desc, eq } from 'drizzle-orm';
import { mailerFor } from './mail';
import { authRoutes } from './routes/auth';
import { classRoutes } from './routes/classes';
import { closingRoutes } from './routes/closing';
import { compileRoutes } from './routes/compile';
import { individualRoutes } from './routes/individuals';
import { learnerRoutes } from './routes/learners';
import { paymentRoutes } from './routes/payments';
import { progressRoutes } from './routes/progress';
import { projectRoutes } from './routes/projects';
import { schoolRoutes } from './routes/schools';
import { shareRoutes } from './routes/shares';
import { usageRoutes } from './routes/usage';

/** A server with what every route needs; changes come only from the pages at `pagesAt`. */
export function newServer(pagesAt: (config: Config) => string) {
  const app = new Hono<AppEnv>().basePath('/v1');

  app.use('*', async (c, next) => {
    const config = loadConfig(c.env);
    const db = database(c.env.DB);
    c.set('config', config);
    c.set('db', db);
    c.set('mailer', mailerFor(c.env, config, db));
    // A request that changes something must come from the lab's own pages: a
    // browser names the page's origin, and another site cannot act with a
    // student's cookie.
    const method = c.req.method;
    if (method !== 'GET' && method !== 'HEAD' && method !== 'OPTIONS') {
      const origin = c.req.header('origin');
      if (origin !== undefined && origin !== pagesAt(config)) {
        return c.json({ error: 'wrong-origin' }, 403);
      }
    }
    await next();
  });

  // Validation errors are safe to show; anything else is logged and hidden.
  app.onError((error, c) => {
    if (error instanceof HTTPException && error.status < 500) {
      // A refusal with its own answer, such as "signed-out", keeps it: the lab goes by it.
      if (error.res) return error.getResponse();
      return c.json({ error: 'bad-request', message: error.message }, error.status);
    }
    console.error('request failed', error);
    return c.json({ error: 'internal-error' }, 500);
  });
  app.notFound((c) => c.json({ error: 'not-found' }, 404));
  return app;
}

/**
 * The lab's server: every route under /v1, as in apps/api, but for the owner's,
 * which are only in the lab office (src/office.ts, D-175).
 */
export function createApp() {
  const app = newServer((config) => config.webOrigin);

  app.get('/health', (c) => c.json({ ok: true }));
  // The lab's own address, for pages opened at another one (D-159).
  app.get('/site', (c) => c.json({ origin: c.var.config.webOrigin }));
  app.route('/', authRoutes());
  app.route('/', individualRoutes());
  app.route('/', usageRoutes());
  app.route('/', paymentRoutes());
  app.route('/', projectRoutes());
  app.route('/', shareRoutes());
  app.route('/', progressRoutes());
  app.route('/', schoolRoutes());
  app.route('/', classRoutes());
  app.route('/', learnerRoutes());
  app.route('/', compileRoutes());
  app.route('/', closingRoutes());

  // Development and tests only: the local mailbox, so a test can follow a link.
  app.get('/dev/mail', async (c) => {
    if (!c.var.config.devMailbox) return c.json({ error: 'not-found' }, 404);
    const to = (c.req.query('to') ?? '').toLowerCase();
    const rows = await c.var.db
      .select()
      .from(devMail)
      .where(to ? eq(devMail.to, to) : undefined)
      .orderBy(desc(devMail.id))
      .limit(50);
    return c.json({ messages: rows.reverse() });
  });

  return app;
}
