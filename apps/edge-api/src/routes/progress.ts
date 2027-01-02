import { and, desc, eq, isNull, max, sql } from 'drizzle-orm';
import { Hono } from 'hono';
import { Type } from 'typebox';
import { requireUser } from '../auth/access';
import type { AppEnv } from '../context';
import type { Db } from '../db/client';
import {
  classEnrollments,
  classes,
  lessonAssignments,
  progressEvents,
  schoolMemberships,
} from '../db/schema';
import { body } from '../validate';

/**
 * Lesson progress, as the lab reports it: the routes of apps/api for a
 * learner's own progress, on Workers and D1. Events are made on the device and
 * kept once each, also when sent again after being offline. D-146: this is
 * history, kept 7 days on a free account and in full on a paid one.
 */
const LessonId = Type.String({ pattern: '^[a-z0-9-]{1,60}$' });
/** At most this many in one request: each is one statement, and D1 binds 100 values a statement. */
export const MAX_EVENTS = 100;

/** Adults in a school: their trying a lesson leaves no trace in a class's totals. */
async function isStaff(db: Db, userId: string): Promise<boolean> {
  const rows = await db
    .select({ id: schoolMemberships.id })
    .from(schoolMemberships)
    .where(and(eq(schoolMemberships.userId, userId), isNull(schoolMemberships.endedAt)))
    .limit(1);
  return rows.length > 0;
}

export function progressRoutes() {
  const app = new Hono<AppEnv>();

  /** A learner's progress, sent by the lab; events already received are ignored. */
  app.post('/progress', async (c) => {
    const input = await body(
      c,
      Type.Object(
        {
          events: Type.Array(
            Type.Object(
              {
                id: Type.String({ pattern: '^[0-9a-fA-F-]{36}$' }),
                lessonId: LessonId,
                step: Type.Integer({ minimum: 0, maximum: 100 }),
                outcome: Type.Union([Type.Literal('step-done'), Type.Literal('lesson-done')]),
                at: Type.String({ minLength: 10, maxLength: 40 }),
              },
              { additionalProperties: false },
            ),
            { minItems: 1, maxItems: MAX_EVENTS },
          ),
        },
        { additionalProperties: false },
      ),
    );
    const who = await requireUser(c);
    const { db } = c.var;
    if (who.kind !== 'learner' && (await isStaff(db, who.userId))) return c.json({ kept: 0 });
    const now = Date.now();
    const rows = input.events.filter((e) => Number.isFinite(Date.parse(e.at)));
    if (rows.length === 0) return c.json({ kept: 0 });
    const [first, ...rest] = rows.map((event) =>
      db
        .insert(progressEvents)
        .values({
          learnerId: who.userId,
          lessonId: event.lessonId,
          step: event.step,
          outcome: event.outcome,
          clientEventId: event.id.toLowerCase(),
          // A device clock in the future is not believed.
          occurredAt: new Date(Math.min(Date.parse(event.at), now)),
        })
        .onConflictDoNothing({ target: progressEvents.clientEventId })
        .returning({ id: progressEvents.id }),
    );
    const results = await db.batch([first!, ...rest]);
    const kept = results.reduce((n, inserted) => n + (inserted as unknown[]).length, 0);
    return c.json({ kept });
  });

  /** How far the learner has got in each lesson they have started. */
  app.get('/me/progress', async (c) => {
    const who = await requireUser(c);
    const rows = await c.var.db
      .select({
        lessonId: progressEvents.lessonId,
        steps: sql<number>`count(distinct ${progressEvents.step}) filter (where ${progressEvents.outcome} = 'step-done')`,
        done: sql<number>`max(${progressEvents.outcome} = 'lesson-done')`,
        lastAt: max(progressEvents.occurredAt),
      })
      .from(progressEvents)
      .where(eq(progressEvents.learnerId, who.userId))
      .groupBy(progressEvents.lessonId)
      .orderBy(sql`max(${progressEvents.occurredAt}) desc`);
    return c.json({ lessons: rows.map((r) => ({ ...r, done: Boolean(r.done) })) });
  });

  /** The lessons set for the learner's classes, the newest first: that is today's. */
  app.get('/assignments', async (c) => {
    const who = await requireUser(c);
    const rows = await c.var.db
      .select({
        id: lessonAssignments.id,
        lessonId: lessonAssignments.lessonId,
        dueAt: lessonAssignments.dueAt,
        className: classes.name,
      })
      .from(lessonAssignments)
      .innerJoin(classes, eq(classes.id, lessonAssignments.classId))
      .innerJoin(classEnrollments, eq(classEnrollments.classId, classes.id))
      .where(
        and(
          eq(classEnrollments.learnerId, who.userId),
          isNull(classEnrollments.revokedAt),
          isNull(lessonAssignments.removedAt),
          isNull(classes.archivedAt),
        ),
      )
      .orderBy(desc(lessonAssignments.createdAt));
    return c.json({ assignments: rows });
  });

  return app;
}
