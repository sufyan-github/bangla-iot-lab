import { and, eq, isNotNull, isNull } from 'drizzle-orm';
import type { Context } from 'hono';
import { HTTPException } from 'hono/http-exception';
import type { AppEnv } from '../context';
import type { Db } from '../db/client';
import { consentRecords, guardianLinks, schoolMemberships, schools } from '../db/schema';
import { signedIn, type SignedIn } from './session';

/** The signed-in user, or a 401. */
export async function requireUser(c: Context<AppEnv>): Promise<SignedIn> {
  const who = await signedIn(c);
  if (!who) {
    throw new HTTPException(401, {
      res: new Response(JSON.stringify({ error: 'signed-out' }), {
        status: 401,
        headers: { 'content-type': 'application/json' },
      }),
    });
  }
  return who;
}

/** The signed-in lab owner (a platform admin), or a 401 or 403. */
export async function requireOwner(c: Context<AppEnv>): Promise<SignedIn> {
  const who = await requireUser(c);
  if (who.platformRole !== 'platform_admin') {
    throw new HTTPException(403, {
      res: new Response(JSON.stringify({ error: 'owners-only' }), {
        status: 403,
        headers: { 'content-type': 'application/json' },
      }),
    });
  }
  return who;
}

/** True when the user holds the role in a working school now. */
export async function holds(
  db: Db,
  userId: string,
  schoolId: string,
  role: 'teacher' | 'school_admin',
) {
  const rows = await db
    .select({ id: schoolMemberships.id })
    .from(schoolMemberships)
    .innerJoin(schools, eq(schools.id, schoolMemberships.schoolId))
    .where(
      and(
        eq(schoolMemberships.userId, userId),
        eq(schoolMemberships.schoolId, schoolId),
        eq(schoolMemberships.role, role),
        isNull(schoolMemberships.endedAt),
        eq(schools.status, 'active'),
        isNull(schools.archivedAt),
      ),
    )
    .limit(1);
  return rows.length > 0;
}

/** True for a learner who signed up on their own, with a guardian's permission. */
export async function onOwnAccount(db: Db, userId: string) {
  const rows = await db
    .select({ id: consentRecords.id })
    .from(consentRecords)
    .where(
      and(
        eq(consentRecords.learnerId, userId),
        eq(consentRecords.grantedBy, 'guardian'),
        eq(consentRecords.scope, 'platform_use'),
        isNull(consentRecords.revokedAt),
      ),
    )
    .limit(1);
  return rows.length > 0;
}

/** The guardian who approved a learner's own account, if one has. */
export async function approvedGuardian(db: Db, learnerId: string) {
  const [row] = await db
    .select({ email: guardianLinks.email })
    .from(guardianLinks)
    .where(
      and(
        eq(guardianLinks.learnerId, learnerId),
        isNotNull(guardianLinks.approvedAt),
        isNull(guardianLinks.revokedAt),
      ),
    )
    .limit(1);
  return row ?? null;
}
