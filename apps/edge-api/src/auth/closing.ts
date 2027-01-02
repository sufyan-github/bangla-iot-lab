import { and, eq, isNull, sql } from 'drizzle-orm';
import type { Db } from '../db/client';
import { classes, consentRecords, schoolMemberships, schools, sessions, users } from '../db/schema';

/** Why an account cannot be closed as it is, or null: nothing is left without someone in charge. */
export async function mustHandOn(
  db: Db,
  userId: string,
): Promise<'owner-stays' | 'admin-stays' | null> {
  const [user] = await db
    .select({ platformRole: users.platformRole })
    .from(users)
    .where(eq(users.id, userId));
  if (user?.platformRole === 'platform_admin') return 'owner-stays';
  const admin = await db
    .select({ id: schoolMemberships.id })
    .from(schoolMemberships)
    .where(
      and(
        eq(schoolMemberships.userId, userId),
        eq(schoolMemberships.role, 'school_admin'),
        isNull(schoolMemberships.endedAt),
        // With no other teacher there is no one to hand on to: the school closes too (D-172).
        sql`EXISTS (SELECT 1 FROM school_memberships other WHERE other.school_id = school_memberships.school_id
          AND other.user_id <> ${userId} AND other.ended_at IS NULL)`,
      ),
    )
    .limit(1);
  return admin.length > 0 ? 'admin-stays' : null;
}

/**
 * What closing accounts does (D-100), as statements for one batch, for the
 * accounts `chosen` names: a teacher's classes pass to their school's admin, or
 * end when there is none; a school with no one left closes; memberships end, consent is withdrawn, and no way in remains. The accounts
 * themselves come last, so that `chosen` may go by their being open.
 */
export function closing(db: Db, chosen: ReturnType<typeof sql>, now: Date) {
  const heir = sql`(SELECT m.user_id FROM school_memberships m WHERE m.school_id = classes.school_id
    AND m.role = 'school_admin' AND m.ended_at IS NULL AND m.user_id NOT IN ${chosen} LIMIT 1)`;
  return [
    db
      .update(classes)
      .set({ teacherId: heir as never })
      .where(sql`teacher_id IN ${chosen} AND archived_at IS NULL AND ${heir} IS NOT NULL`),
    db
      .update(classes)
      .set({ archivedAt: now, joinCode: null, joinCodeHash: null, joinCodeExpiresAt: null })
      .where(sql`teacher_id IN ${chosen} AND archived_at IS NULL`),
    db.update(schools).set({ archivedAt: now }).where(sql`archived_at IS NULL
        AND id IN (SELECT school_id FROM school_memberships WHERE user_id IN ${chosen} AND ended_at IS NULL)
        AND NOT EXISTS (SELECT 1 FROM school_memberships m WHERE m.school_id = schools.id
          AND m.ended_at IS NULL AND m.user_id NOT IN ${chosen})`),
    db
      .update(schoolMemberships)
      .set({ endedAt: now })
      .where(sql`user_id IN ${chosen} AND ended_at IS NULL`),
    db
      .update(consentRecords)
      .set({ revokedAt: now })
      .where(sql`learner_id IN ${chosen} AND revoked_at IS NULL`),
    db
      .update(sessions)
      .set({ revokedAt: now })
      .where(sql`user_id IN ${chosen} AND revoked_at IS NULL`),
    db
      .update(users)
      .set({ deactivatedAt: now, signInKeyHash: null })
      .where(sql`id IN ${chosen}`),
  ] as const;
}

/** Closes one account for good. Its data goes later, with the daily cleaning (src/retention.ts). */
export async function closeAccount(db: Db, userId: string): Promise<void> {
  await db.batch(closing(db, sql`(${userId})`, new Date()));
}
