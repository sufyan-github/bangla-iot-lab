import { eq, sql } from 'drizzle-orm';
import type { Context } from 'hono';
import type { AppEnv } from '../context';
import type { Db } from '../db/client';
import { tries } from '../db/schema';
import { sha256 } from './crypto';

/**
 * How often someone may try (D-174). Two kinds of limit, for two dangers:
 *
 * - For one account, counted in the database: wrong passwords, and emails
 *   asked for. What was typed is counted whether or not it has an account, so
 *   the answer tells no one which it was. Only its SHA-256 is kept, for as
 *   long as the count runs.
 * - For one connection, counted by Cloudflare and kept nowhere by us: the lab
 *   stores no IP address. A whole school may share one connection, so these
 *   are wide.
 */
const MINUTE = 60_000;
export const PASSWORD_TRIES = { most: 20, forMs: 15 * MINUTE };
export const EMAILS_ASKED = { most: 5, forMs: 60 * MINUTE };

const keyOf = (kind: 'password' | 'email', who: string) =>
  sha256(`${kind}:${who.trim().toLowerCase()}`);

/** Counts one more, and says whether that is still within the limit. */
async function count(db: Db, key: string, limit: { most: number; forMs: number }) {
  const now = Date.now();
  const until = now + limit.forMs;
  const [row] = await db
    .insert(tries)
    .values({ key, count: 1, until: new Date(until) })
    .onConflictDoUpdate({
      target: tries.key,
      set: {
        count: sql`CASE WHEN ${tries.until} <= ${now} THEN 1 ELSE ${tries.count} + 1 END`,
        until: sql`CASE WHEN ${tries.until} <= ${now} THEN ${until} ELSE ${tries.until} END`,
      },
    })
    .returning({ count: tries.count });
  return row!.count;
}

/**
 * Counts a try at an account's password, before it is checked, so that many
 * sent at once are all counted. `first` is the one that met the limit.
 */
export async function passwordTry(db: Db, who: string) {
  const n = await count(db, await keyOf('password', who), PASSWORD_TRIES);
  return { allowed: n <= PASSWORD_TRIES.most, first: n === PASSWORD_TRIES.most + 1 };
}
/** The right password, or a new one: the count begins again. */
export async function forgetTries(db: Db, who: string): Promise<void> {
  await db.delete(tries).where(eq(tries.key, await keyOf('password', who)));
}
/** Whether one more email may be asked for to this address or sign-in name. */
export async function emailTry(db: Db, who: string): Promise<boolean> {
  return (await count(db, await keyOf('email', who), EMAILS_ASKED)) <= EMAILS_ASKED.most;
}

/** The limits Cloudflare counts, as wrangler.jsonc names them. */
type Limiter = 'ACCOUNT_LIMIT' | 'MAIL_LIMIT' | 'CONNECTION_LIMIT';

/** Whether this connection is within a limit. Where there is no limiter, or no address, it is. */
export async function withinLimit(
  c: Context<AppEnv>,
  limiter: Limiter,
  about = '',
): Promise<boolean> {
  const address = c.req.header('cf-connecting-ip');
  const binding = (c.env as Partial<Record<Limiter, RateLimit>>)[limiter];
  if (!address || !binding) return true;
  const { success } = await binding.limit({ key: `${address} ${about}` });
  return success;
}
