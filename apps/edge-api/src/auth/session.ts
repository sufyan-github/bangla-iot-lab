import { and, eq, gt, isNull } from 'drizzle-orm';
import type { Context } from 'hono';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import type { AppEnv } from '../context';
import type { Db } from '../db/client';
import { auditLogs, sessions, usageEvents, users } from '../db/schema';
import { randomToken, sha256 } from './crypto';

/**
 * Sessions, as in apps/api: a random token in an HttpOnly cookie, its SHA-256
 * in the database. Without "keep me signed in" the cookie ends with the
 * browser (and the server gives up after 12 hours); with it, 30 days.
 * The pages and this server share one address, so the cookie is first-party.
 */
export const SESSION_COOKIE = 'bl_session';
export const SESSION_DAYS = 30;
export const SHORT_SESSION_HOURS = 12;

const secure = (c: Context<AppEnv>) => new URL(c.req.url).protocol === 'https:';

function cookieOptions(c: Context<AppEnv>) {
  return { path: '/', httpOnly: true, secure: secure(c), sameSite: 'Lax' as const };
}

export async function startSession(
  c: Context<AppEnv>,
  userId: string,
  persistent = false,
): Promise<void> {
  const token = randomToken();
  const lifetimeMs = persistent
    ? SESSION_DAYS * 24 * 60 * 60 * 1000
    : SHORT_SESSION_HOURS * 60 * 60 * 1000;
  const now = new Date();
  // Every sign-in is also counted in the usage the owner sees (D-146).
  await c.var.db.batch([
    c.var.db.insert(sessions).values({
      userId,
      tokenHash: await sha256(token),
      expiresAt: new Date(now.getTime() + lifetimeMs),
      persistent,
    }),
    c.var.db.insert(usageEvents).values({ userId, kind: 'sign-in', occurredAt: now }),
  ]);
  setCookie(c, SESSION_COOKIE, token, {
    ...cookieOptions(c),
    ...(persistent ? { maxAge: SESSION_DAYS * 86400 } : {}),
  });
}

export function clearSessionCookie(c: Context<AppEnv>): void {
  deleteCookie(c, SESSION_COOKIE, cookieOptions(c));
}

/** Ends every session of a user, as after a password reset. */
export async function endAllSessions(db: Db, userId: string): Promise<void> {
  await db
    .update(sessions)
    .set({ revokedAt: new Date() })
    .where(and(eq(sessions.userId, userId), isNull(sessions.revokedAt)));
}

export async function endSession(db: Db, sessionId: string): Promise<void> {
  await db.update(sessions).set({ revokedAt: new Date() }).where(eq(sessions.id, sessionId));
}

export interface SignedIn {
  sessionId: string;
  userId: string;
  kind: 'adult' | 'learner';
  displayName: string;
  locale: string;
  platformRole: string | null;
  paidUntil: Date | null;
}

/** Who the request is from, or null when it has no live session. */
export async function signedIn(c: Context<AppEnv>): Promise<SignedIn | null> {
  const token = getCookie(c, SESSION_COOKIE);
  if (!token) return null;
  const [row] = await c.var.db
    .select({
      sessionId: sessions.id,
      userId: users.id,
      kind: users.kind,
      displayName: users.displayName,
      locale: users.locale,
      platformRole: users.platformRole,
      paidUntil: users.paidUntil,
    })
    .from(sessions)
    .innerJoin(users, eq(users.id, sessions.userId))
    .where(
      and(
        eq(sessions.tokenHash, await sha256(token)),
        isNull(sessions.revokedAt),
        gt(sessions.expiresAt, new Date()),
        isNull(users.deactivatedAt),
        isNull(users.suspendedAt),
      ),
    )
    .limit(1);
  return row ?? null;
}

/** Records a security-relevant action: identifiers only, never content. */
export async function audit(
  db: Db,
  entry: {
    actorId?: string | null;
    schoolId?: string | null;
    action: string;
    targetType?: string;
    targetId?: string;
  },
): Promise<void> {
  await db.insert(auditLogs).values({
    actorId: entry.actorId ?? null,
    schoolId: entry.schoolId ?? null,
    action: entry.action,
    targetType: entry.targetType ?? null,
    targetId: entry.targetId ?? null,
  });
}
