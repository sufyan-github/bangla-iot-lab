import { and, eq, isNotNull, isNull, sql } from 'drizzle-orm';
import { createMiddleware } from 'hono/factory';
import type { JWTVerifyGetKey } from 'jose';
import { newServer } from './app';
import { ACCESS_HEADER, accessEmail, accessSettings } from './auth/cloudflare-access';
import type { AppEnv } from './context';
import { database, type Db } from './db/client';
import { users } from './db/schema';
import { ownerPaymentRoutes } from './routes/owner-payments';
import { ownerRoutes } from './routes/owner';
import { ownerUsageRoutes } from './routes/owner-usage';

/** The lab's owner with this email, or null. */
async function ownerBy(db: Db, email: string) {
  const [owner] = await db
    .select({ userId: users.id, name: users.displayName, email: users.email })
    .from(users)
    .where(
      and(
        sql`lower(${users.email}) = ${email}`,
        eq(users.platformRole, 'platform_admin'),
        isNotNull(users.emailVerifiedAt),
        isNull(users.suspendedAt),
        isNull(users.deactivatedAt),
      ),
    )
    .limit(1);
  return owner ?? null;
}

/** Who is at the door: Access's word for the email, and the lab's for its being the owner's. */
export async function ownerAt(request: Request, env: Env, keys?: JWTVerifyGetKey) {
  const settings = accessSettings(env);
  if (!settings) return null;
  const email = await accessEmail(request.headers.get(ACCESS_HEADER), settings, keys);
  return email ? ownerBy(database(env.DB), email) : null;
}

/** The office's server: the owner's routes, and no others of the lab's. */
export function createOffice(keys?: JWTVerifyGetKey) {
  // With no address set, nothing may be changed from anywhere.
  const app = newServer((config) => config.officeOrigin ?? 'no address');
  app.use(
    '*',
    createMiddleware<AppEnv>(async (c, next) => {
      const owner = await ownerAt(c.req.raw, c.env, keys);
      if (!owner) return c.json({ error: 'owners-only' }, 403);
      // Here a page's origin must be named: nothing but the office's own page asks for changes.
      if (c.req.method !== 'GET' && !c.req.header('origin')) {
        return c.json({ error: 'wrong-origin' }, 403);
      }
      c.set('owner', { userId: owner.userId });
      await next();
    }),
  );
  app.get('/me', async (c) => {
    const owner = await ownerAt(c.req.raw, c.env, keys);
    return c.json({
      owner: { name: owner!.name, email: owner!.email },
      lab: c.var.config.webOrigin,
    });
  });
  app.route('/', ownerRoutes());
  app.route('/', ownerPaymentRoutes());
  app.route('/', ownerUsageRoutes());
  return app;
}
