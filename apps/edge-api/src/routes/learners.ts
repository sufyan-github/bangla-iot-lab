import { and, count, desc, eq, gt, isNull, ne } from 'drizzle-orm';
import { Hono } from 'hono';
import { Type } from 'typebox';
import { requireUser } from '../auth/access';
import { hashCode, makeCode } from '../auth/crypto';
import { withinLimit } from '../auth/limits';
import { audit, signedIn, startSession } from '../auth/session';
import type { AppEnv } from '../context';
import { isUniqueViolation } from '../db/errors';
import { uuidv7 } from '../db/ids';
import {
  classEnrollments,
  classes,
  consentRecords,
  lessonAssignments,
  schools,
  sessions,
  users,
} from '../db/schema';
import { body } from '../validate';
import { classMates, enrol, isFull, nameTaken, PLATFORM_POLICY_VERSION } from './classes';
import { Pseudonym } from './individuals';

/**
 * Learners of a class (D-172): they join with its code and a nickname, and are
 * given a key for other devices. No email, phone, password or real name.
 */
export function learnerRoutes() {
  const app = new Hono<AppEnv>();

  /**
   * Joins a class. Signed out, this makes a new learner and gives their key; a
   * learner already signed in joins on the account they have.
   */
  app.post('/join', async (c) => {
    if (!c.var.config.schoolsOpen) return c.json({ error: 'not-found' }, 404);
    const input = await body(
      c,
      Type.Object(
        {
          code: Type.String({ minLength: 4, maxLength: 20 }),
          pseudonym: Pseudonym,
          keep: Type.Optional(Type.Boolean()),
        },
        { additionalProperties: false },
      ),
    );
    if (!(await withinLimit(c, 'CONNECTION_LIMIT'))) {
      return c.json({ error: 'too-many-tries' }, 429);
    }
    const { db } = c.var;
    const pseudonym = input.pseudonym.trim();
    if ([...pseudonym].length < 2) return c.json({ error: 'bad-request' }, 400);
    const [row] = await db
      .select({ found: classes })
      .from(classes)
      .innerJoin(schools, eq(schools.id, classes.schoolId))
      .where(
        and(
          eq(classes.joinCodeHash, await hashCode(input.code)),
          gt(classes.joinCodeExpiresAt, new Date()),
          isNull(classes.archivedAt),
          eq(schools.status, 'active'),
          isNull(schools.archivedAt),
        ),
      )
      .limit(1);
    if (!row) return c.json({ error: 'no-such-code' }, 404);
    const { found } = row;
    const who = await signedIn(c);
    // A grown-up trying the code on their own device would take a learner's place.
    if (who && who.kind !== 'learner') return c.json({ error: 'learners-only' }, 403);

    const there = await classMates(db, found.id);
    const mine = who ? there.find((e) => e.learnerId === who.userId) : undefined;
    if (mine && !mine.revokedAt) return c.json({ error: 'already-in-class' }, 409);
    if (isFull(there)) return c.json({ error: 'class-full' }, 409);
    if (nameTaken(there, pseudonym, who?.userId)) return c.json({ error: 'pseudonym-taken' }, 409);

    const learnerId = who?.userId ?? uuidv7();
    const key = who ? null : makeCode(3);
    const enrolment = enrol(db, found.id, learnerId, pseudonym);
    // The school's permission, which the teacher confirmed for the class.
    const consent = db.insert(consentRecords).values({
      learnerId,
      schoolId: found.schoolId,
      scope: 'platform_use',
      grantedBy: 'school',
      policyVersion: PLATFORM_POLICY_VERSION,
      recordedBy: found.teacherId,
    });
    try {
      // One batch: all of it, or none.
      if (key) {
        const learner = db.insert(users).values({
          id: learnerId,
          kind: 'learner',
          displayName: pseudonym,
          signInKeyHash: await hashCode(key),
        });
        await db.batch([learner, enrolment, consent]);
      } else await db.batch([enrolment, consent]);
    } catch (error) {
      // Two at once with one nickname: the unique index lets one in.
      if (isUniqueViolation(error)) return c.json({ error: 'pseudonym-taken' }, 409);
      throw error;
    }
    await audit(db, {
      actorId: learnerId,
      schoolId: found.schoolId,
      action: 'class.join',
      targetType: 'class',
      targetId: found.id,
    });
    if (key) await startSession(c, learnerId, input.keep ?? false);
    const [today] = await db
      .select({ lessonId: lessonAssignments.lessonId })
      .from(lessonAssignments)
      .where(and(eq(lessonAssignments.classId, found.id), isNull(lessonAssignments.removedAt)))
      .orderBy(desc(lessonAssignments.createdAt))
      .limit(1);
    return c.json(
      {
        className: found.name,
        pseudonym,
        lessonId: today?.lessonId ?? null,
        ...(key ? { key } : {}),
      },
      201,
    );
  });

  /** A learner signs in on another device with their key. */
  app.post('/auth/key', async (c) => {
    if (!c.var.config.schoolsOpen) return c.json({ error: 'not-found' }, 404);
    const input = await body(
      c,
      Type.Object(
        {
          key: Type.String({ minLength: 8, maxLength: 30 }),
          keep: Type.Optional(Type.Boolean()),
        },
        { additionalProperties: false },
      ),
    );
    if (!(await withinLimit(c, 'CONNECTION_LIMIT'))) {
      return c.json({ error: 'too-many-tries' }, 429);
    }
    const { db } = c.var;
    const [learner] = await db
      .select({ id: users.id, suspendedAt: users.suspendedAt })
      .from(users)
      .where(
        and(
          eq(users.signInKeyHash, await hashCode(input.key)),
          eq(users.kind, 'learner'),
          isNull(users.deactivatedAt),
        ),
      )
      .limit(1);
    if (!learner) return c.json({ error: 'wrong-key' }, 401);
    if (learner.suspendedAt !== null) return c.json({ error: 'account-suspended' }, 403);
    await audit(db, { actorId: learner.id, action: 'auth.key-sign-in' });
    await startSession(c, learner.id, input.keep ?? false);
    return c.json({ ok: true });
  });

  /** A new key for the learner signed in: the old key and other devices' sessions stop. */
  app.post('/me/key', async (c) => {
    const who = await requireUser(c);
    const { db } = c.var;
    const [classesOf] = await db
      .select({ n: count() })
      .from(classEnrollments)
      .where(and(eq(classEnrollments.learnerId, who.userId), isNull(classEnrollments.revokedAt)));
    if (who.kind !== 'learner' || classesOf!.n === 0) {
      return c.json({ error: 'learners-only' }, 403);
    }
    const key = makeCode(3);
    await db.batch([
      db
        .update(users)
        .set({ signInKeyHash: await hashCode(key) })
        .where(eq(users.id, who.userId)),
      db
        .update(sessions)
        .set({ revokedAt: new Date() })
        .where(
          and(
            eq(sessions.userId, who.userId),
            ne(sessions.id, who.sessionId),
            isNull(sessions.revokedAt),
          ),
        ),
    ]);
    await audit(db, { actorId: who.userId, action: 'auth.new-key' });
    return c.json({ key });
  });

  return app;
}
