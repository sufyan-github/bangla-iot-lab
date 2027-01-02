import { and, asc, count, desc, eq, isNull, max, sql } from 'drizzle-orm';
import { Hono, type Context } from 'hono';
import { Type } from 'typebox';
import { onOwnAccount, requireUser, holds } from '../auth/access';
import { closeAccount } from '../auth/closing';
import { hashCode, makeCode } from '../auth/crypto';
import { audit } from '../auth/session';
import type { AppEnv } from '../context';
import type { Db } from '../db/client';
import { uuidv7 } from '../db/ids';
import {
  classEnrollments,
  classes,
  lessonAssignments,
  progressEvents,
  schools,
  sessions,
  users,
} from '../db/schema';
import { body } from '../validate';

/**
 * A teacher's classes (D-172), on Workers and D1. A class is made by a teacher
 * of a school the owner has approved, who confirms the school's permission for
 * its learners. Learners join with the code (src/routes/learners.ts).
 *
 * The teacher sees, by nickname, which steps of the lessons set for the class
 * each learner has done: to know whom to help. Nothing else of a learner's:
 * not their circuits, other lessons or use of the lab.
 */
export const JOIN_CODE_DAYS = 14;
/** What a school agrees to for its learners. */
export const PLATFORM_POLICY_VERSION = 'class-progress-2027-01';
export const MAX_CLASSES = 30;
export const MAX_LEARNERS = 100;
/** Lessons set for one class at a time. */
const MAX_LESSONS = 60;

const LessonId = Type.String({ pattern: '^[a-z0-9-]{1,60}$' });

/** The teacher's own class that is open, in a working school; or null. */
async function ownClass(db: Db, teacherId: string, classId: string) {
  const [row] = await db
    .select({ class: classes })
    .from(classes)
    .innerJoin(schools, eq(schools.id, classes.schoolId))
    .where(
      and(
        eq(classes.id, classId),
        eq(classes.teacherId, teacherId),
        isNull(classes.archivedAt),
        eq(schools.status, 'active'),
        isNull(schools.archivedAt),
      ),
    )
    .limit(1);
  return row?.class ?? null;
}

async function freshCode() {
  const code = makeCode(2);
  return {
    joinCode: code,
    joinCodeHash: await hashCode(code),
    joinCodeExpiresAt: new Date(Date.now() + JOIN_CODE_DAYS * 86_400_000),
  };
}

type Mate = { learnerId: string; pseudonym: string; revokedAt: Date | null };
/** Everyone who is or was in the class. */
export const classMates = (db: Db, classId: string): Promise<Mate[]> =>
  db
    .select({
      learnerId: classEnrollments.learnerId,
      pseudonym: classEnrollments.pseudonym,
      revokedAt: classEnrollments.revokedAt,
    })
    .from(classEnrollments)
    .where(eq(classEnrollments.classId, classId));
export const isFull = (mates: Mate[]) =>
  mates.filter((mate) => !mate.revokedAt).length >= MAX_LEARNERS;
const plain = (name: string) => name.normalize('NFC').toLowerCase();
/** Whether the nickname is, or was, another learner's in the class. */
export const nameTaken = (mates: Mate[], pseudonym: string, learnerId?: string) =>
  mates.some((mate) => mate.learnerId !== learnerId && plain(mate.pseudonym) === plain(pseudonym));
/** Puts a learner in the class; one who left it before comes back on the same enrolment. */
export const enrol = (db: Db, classId: string, learnerId: string, pseudonym: string) =>
  db
    .insert(classEnrollments)
    .values({ classId, learnerId, pseudonym })
    .onConflictDoUpdate({
      target: [classEnrollments.classId, classEnrollments.learnerId],
      set: { pseudonym, revokedAt: null },
    });

const currentIn = (classId: string) =>
  and(eq(classEnrollments.classId, classId), isNull(classEnrollments.revokedAt));

export function classRoutes() {
  const app = new Hono<AppEnv>();

  // Closed until schools are open (D-158), whatever is asked.
  app.use('/classes/*', async (c, next) =>
    c.var.config.schoolsOpen ? next() : c.json({ error: 'not-found' }, 404),
  );
  app.use('/classes', async (c, next) =>
    c.var.config.schoolsOpen ? next() : c.json({ error: 'not-found' }, 404),
  );

  /** The teacher and their class named in the address, or an answer saying why not. */
  async function teacherOf(c: Context<AppEnv>) {
    const who = await requireUser(c);
    const own = await ownClass(c.var.db, who.userId, c.req.param('id')!);
    return { who, own };
  }
  const note = (
    c: Context<AppEnv>,
    actorId: string,
    schoolId: string,
    action: string,
    id: string,
  ) => audit(c.var.db, { actorId, schoolId, action, targetType: 'class', targetId: id });

  app.post('/classes', async (c) => {
    const input = await body(
      c,
      Type.Object(
        {
          schoolId: Type.String({ maxLength: 40 }),
          name: Type.String({ minLength: 1, maxLength: 60, pattern: '\\S' }),
          grade: Type.Integer({ minimum: 6, maximum: 12 }),
          /** The teacher confirms the school has permission for these learners to use the lab. */
          schoolConsent: Type.Literal(true),
        },
        { additionalProperties: false },
      ),
    );
    const who = await requireUser(c);
    const { db } = c.var;
    if (who.kind !== 'adult' || !(await holds(db, who.userId, input.schoolId, 'teacher'))) {
      return c.json({ error: 'not-a-teacher-here' }, 403);
    }
    const [open] = await db
      .select({ n: count() })
      .from(classes)
      .where(and(eq(classes.teacherId, who.userId), isNull(classes.archivedAt)));
    if ((open?.n ?? 0) >= MAX_CLASSES) return c.json({ error: 'too-many-classes' }, 409);
    const id = uuidv7();
    await db.insert(classes).values({
      id,
      schoolId: input.schoolId,
      teacherId: who.userId,
      name: input.name.trim(),
      grade: input.grade,
      ...(await freshCode()),
    });
    await note(c, who.userId, input.schoolId, 'class.create', id);
    return c.json({ id }, 201);
  });

  /** The teacher's open classes, the newest first, each with its code and its size. */
  app.get('/classes', async (c) => {
    const who = await requireUser(c);
    const rows = await c.var.db
      .select({
        id: classes.id,
        schoolId: classes.schoolId,
        name: classes.name,
        grade: classes.grade,
        joinCode: classes.joinCode,
        joinCodeExpiresAt: classes.joinCodeExpiresAt,
        learners: count(classEnrollments.id),
      })
      .from(classes)
      .innerJoin(schools, eq(schools.id, classes.schoolId))
      .leftJoin(
        classEnrollments,
        and(eq(classEnrollments.classId, classes.id), isNull(classEnrollments.revokedAt)),
      )
      .where(
        and(
          eq(classes.teacherId, who.userId),
          isNull(classes.archivedAt),
          eq(schools.status, 'active'),
          isNull(schools.archivedAt),
        ),
      )
      .groupBy(classes.id)
      .orderBy(desc(classes.createdAt));
    return c.json({ classes: rows });
  });

  /** A new join code; the old one stops working. */
  app.post('/classes/:id/join-code', async (c) => {
    const { who, own } = await teacherOf(c);
    if (!own) return c.json({ error: 'no-such-class' }, 404);
    const code = await freshCode();
    await c.var.db.update(classes).set(code).where(eq(classes.id, own.id));
    await note(c, who.userId, own.schoolId, 'class.join-code', own.id);
    return c.json({ joinCode: code.joinCode, joinCodeExpiresAt: code.joinCodeExpiresAt });
  });

  /** Ends a class: its code stops, and its learners' work goes by the ordinary rule. */
  app.post('/classes/:id/archive', async (c) => {
    const { who, own } = await teacherOf(c);
    if (!own) return c.json({ error: 'no-such-class' }, 404);
    await c.var.db
      .update(classes)
      .set({ archivedAt: new Date(), joinCode: null, joinCodeHash: null, joinCodeExpiresAt: null })
      .where(eq(classes.id, own.id));
    await note(c, who.userId, own.schoolId, 'class.archive', own.id);
    return c.json({ ok: true });
  });

  /** Sets a lesson for the class; one set before comes to the front again. */
  app.post('/classes/:id/assignments', async (c) => {
    const input = await body(
      c,
      Type.Object({ lessonId: LessonId }, { additionalProperties: false }),
    );
    const { who, own } = await teacherOf(c);
    if (!own) return c.json({ error: 'no-such-class' }, 404);
    const { db } = c.var;
    const set = await db
      .select({ id: lessonAssignments.id, lessonId: lessonAssignments.lessonId })
      .from(lessonAssignments)
      .where(and(eq(lessonAssignments.classId, own.id), isNull(lessonAssignments.removedAt)));
    const before = set.find((a) => a.lessonId === input.lessonId);
    if (!before && set.length >= MAX_LESSONS) return c.json({ error: 'too-many-lessons' }, 409);
    const now = new Date();
    if (before) {
      await db
        .update(lessonAssignments)
        .set({ createdAt: now })
        .where(eq(lessonAssignments.id, before.id));
    } else {
      await db
        .insert(lessonAssignments)
        .values({ classId: own.id, lessonId: input.lessonId, createdAt: now });
    }
    await note(c, who.userId, own.schoolId, 'class.assign-lesson', own.id);
    return c.json({ ok: true }, 201);
  });

  /**
   * The class at work: the lessons set, the newest first, and how far each
   * learner has got in one of them (the newest, or `?lesson=`).
   */
  app.get('/classes/:id/board', async (c) => {
    const { own } = await teacherOf(c);
    if (!own) return c.json({ error: 'no-such-class' }, 404);
    const { db } = c.var;
    const set = await db
      .select({ lessonId: lessonAssignments.lessonId })
      .from(lessonAssignments)
      .where(and(eq(lessonAssignments.classId, own.id), isNull(lessonAssignments.removedAt)))
      .orderBy(desc(lessonAssignments.createdAt));
    const lessons = set.map((a) => a.lessonId);
    const asked = c.req.query('lesson');
    // Only a lesson the teacher set: what else a learner does is their own.
    if (asked !== undefined && !lessons.includes(asked)) {
      return c.json({ error: 'no-such-assignment' }, 404);
    }
    const lessonId = asked ?? lessons[0] ?? null;
    const learners = await db
      .select({
        enrolment: classEnrollments.id,
        pseudonym: classEnrollments.pseudonym,
        steps: sql<number>`count(distinct ${progressEvents.step}) filter (where ${progressEvents.outcome} = 'step-done')`,
        done: sql<number>`coalesce(max(${progressEvents.outcome} = 'lesson-done'), 0)`,
        /** When they last finished a step, to tell who has been on one for long. */
        lastAt: max(progressEvents.occurredAt),
      })
      .from(classEnrollments)
      .leftJoin(
        progressEvents,
        and(
          eq(progressEvents.learnerId, classEnrollments.learnerId),
          eq(progressEvents.lessonId, lessonId ?? ''),
        ),
      )
      .where(currentIn(own.id))
      .groupBy(classEnrollments.id)
      .orderBy(asc(classEnrollments.pseudonym));
    return c.json({
      lessonId,
      lessons,
      // The times above go by this clock, not the teacher's.
      now: Date.now(),
      learners: learners.map((l) => ({ ...l, done: Boolean(l.done) })),
    });
  });

  /** The enrolment in this class that is still current, or null. */
  async function enrolled(db: Db, classId: string, enrolment: string) {
    const [row] = await db
      .select()
      .from(classEnrollments)
      .where(and(eq(classEnrollments.id, enrolment), currentIn(classId)))
      .limit(1);
    return row ?? null;
  }

  /**
   * Takes a learner out of the class. One who came only through this class can
   * no longer sign in, and their account is emptied later (src/retention.ts).
   */
  app.post('/classes/:id/learners/:enrolment/remove', async (c) => {
    const { who, own } = await teacherOf(c);
    if (!own) return c.json({ error: 'no-such-class' }, 404);
    const { db } = c.var;
    const row = await enrolled(db, own.id, c.req.param('enrolment'));
    if (!row) return c.json({ error: 'no-such-learner' }, 404);
    await db
      .update(classEnrollments)
      .set({ revokedAt: new Date() })
      .where(eq(classEnrollments.id, row.id));
    const [others] = await db
      .select({ n: count() })
      .from(classEnrollments)
      .where(
        and(eq(classEnrollments.learnerId, row.learnerId), isNull(classEnrollments.revokedAt)),
      );
    if (others!.n === 0 && !(await onOwnAccount(db, row.learnerId))) {
      await closeAccount(db, row.learnerId);
    }
    await note(c, who.userId, own.schoolId, 'class.remove-learner', own.id);
    return c.json({ ok: true });
  });

  /** Moves a learner to another class of the same teacher and school, with the same nickname. */
  app.post('/classes/:id/learners/:enrolment/move', async (c) => {
    const input = await body(
      c,
      Type.Object({ to: Type.String({ maxLength: 40 }) }, { additionalProperties: false }),
    );
    const { who, own } = await teacherOf(c);
    const { db } = c.var;
    const to = await ownClass(db, who.userId, input.to);
    if (!own || !to || to.id === own.id || to.schoolId !== own.schoolId) {
      return c.json({ error: 'no-such-class' }, 404);
    }
    const row = await enrolled(db, own.id, c.req.param('enrolment'));
    if (!row) return c.json({ error: 'no-such-learner' }, 404);
    const there = await classMates(db, to.id);
    const mine = there.find((e) => e.learnerId === row.learnerId);
    if (mine && !mine.revokedAt) return c.json({ error: 'already-in-class' }, 409);
    if (isFull(there)) return c.json({ error: 'class-full' }, 409);
    if (nameTaken(there, row.pseudonym, row.learnerId)) {
      return c.json({ error: 'pseudonym-taken' }, 409);
    }
    await db.batch([
      enrol(db, to.id, row.learnerId, row.pseudonym),
      db
        .update(classEnrollments)
        .set({ revokedAt: new Date() })
        .where(eq(classEnrollments.id, row.id)),
    ]);
    await note(c, who.userId, own.schoolId, 'class.move-learner', to.id);
    return c.json({ ok: true });
  });

  /** A new key for a learner who lost theirs; the old key and their sessions stop working. */
  app.post('/classes/:id/learners/:enrolment/key', async (c) => {
    const { who, own } = await teacherOf(c);
    if (!own) return c.json({ error: 'no-such-class' }, 404);
    const { db } = c.var;
    const row = await enrolled(db, own.id, c.req.param('enrolment'));
    if (!row) return c.json({ error: 'no-such-learner' }, 404);
    // Someone with an account of their own signs in with a password, which is not the teacher's.
    if (await onOwnAccount(db, row.learnerId)) return c.json({ error: 'own-account' }, 409);
    const key = makeCode(3);
    await db.batch([
      db
        .update(users)
        .set({ signInKeyHash: await hashCode(key) })
        .where(eq(users.id, row.learnerId)),
      db
        .update(sessions)
        .set({ revokedAt: new Date() })
        .where(and(eq(sessions.userId, row.learnerId), isNull(sessions.revokedAt))),
    ]);
    await note(c, who.userId, own.schoolId, 'class.new-learner-key', own.id);
    return c.json({ key });
  });

  return app;
}
