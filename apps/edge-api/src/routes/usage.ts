import { and, gte, sql } from 'drizzle-orm';
import { Hono } from 'hono';
import { Type } from 'typebox';
import { requireOwner, requireUser } from '../auth/access';
import type { AppEnv } from '../context';
import { USAGE_KINDS, usageEvents } from '../db/schema';
import { body } from '../validate';

/**
 * What signed-in users do in the lab (D-146), kept in the lab's own database
 * only. The lab sends events in small groups, also after being offline; each
 * has an id made on the device, so one sent twice is kept once.
 */
const MAX_EVENTS = 50;
const DAY_MS = 24 * 60 * 60 * 1000;

const UsageEvent = Type.Object(
  {
    id: Type.String({ pattern: '^[0-9a-fA-F-]{36}$' }),
    kind: Type.Union(USAGE_KINDS.filter((k) => k !== 'sign-in').map((k) => Type.Literal(k))),
    /** A page's path or a lesson's id: never anything the student typed. */
    detail: Type.Optional(Type.String({ maxLength: 120, pattern: '^[A-Za-z0-9/._:-]*$' })),
    /** For time-spent: seconds the lab was open and in use, at most an hour a report. */
    seconds: Type.Optional(Type.Integer({ minimum: 0, maximum: 3600 })),
    /** When it happened, as an ISO time from the device. */
    at: Type.String({ minLength: 10, maxLength: 40 }),
  },
  { additionalProperties: false },
);

export function usageRoutes() {
  const app = new Hono<AppEnv>();

  app.post('/usage', async (c) => {
    const input = await body(
      c,
      Type.Object(
        { events: Type.Array(UsageEvent, { minItems: 1, maxItems: MAX_EVENTS }) },
        { additionalProperties: false },
      ),
    );
    const who = await requireUser(c);
    const { db } = c.var;
    const now = Date.now();
    // A device's clock may be wrong; nothing from the future, nothing older than history is kept.
    const rows = input.events
      .map((e) => ({ ...e, time: Date.parse(e.at) }))
      .filter(
        (e) =>
          Number.isFinite(e.time) && e.time <= now + 5 * 60 * 1000 && e.time >= now - 7 * DAY_MS,
      );
    if (rows.length > 0) {
      // One statement each: D1 binds at most 100 values in a statement.
      const [first, ...rest] = rows.map((e) =>
        db
          .insert(usageEvents)
          .values({
            userId: who.userId,
            kind: e.kind,
            detail: e.detail ?? null,
            seconds: e.kind === 'time-spent' ? (e.seconds ?? 0) : null,
            clientEventId: e.id.toLowerCase(),
            occurredAt: new Date(e.time),
          })
          .onConflictDoNothing({ target: usageEvents.clientEventId }),
      );
      await db.batch([first!, ...rest]);
    }
    return c.json({ ok: true, kept: rows.length }, 202);
  });

  /**
   * The owner's view of use, day by day (Bangladesh time) for the last `days`
   * days: people active, sign-ins, lessons opened, circuits made, programs
   * run and minutes spent; and the lessons opened most.
   */
  app.get('/owner/usage', async (c) => {
    await requireOwner(c);
    const days = Math.min(Math.max(Number(c.req.query('days') ?? 7) || 7, 1), 90);
    const since = new Date(Date.now() - days * DAY_MS);
    const { db } = c.var;
    // Bangladesh is UTC+6 all year.
    const day = sql<string>`date((${usageEvents.occurredAt} / 1000) + 6 * 3600, 'unixepoch')`;
    const perDay = await db
      .select({
        day,
        people: sql<number>`count(distinct ${usageEvents.userId})`,
        signIns: sql<number>`sum(${usageEvents.kind} = 'sign-in')`,
        lessonsOpened: sql<number>`sum(${usageEvents.kind} = 'lesson-open')`,
        circuitsMade: sql<number>`sum(${usageEvents.kind} = 'circuit-made')`,
        programsRun: sql<number>`sum(${usageEvents.kind} = 'program-run')`,
        minutes: sql<number>`coalesce(sum(${usageEvents.seconds}), 0) / 60`,
      })
      .from(usageEvents)
      .where(gte(usageEvents.occurredAt, since))
      .groupBy(day)
      .orderBy(day);
    const topLessons = await db
      .select({ lessonId: usageEvents.detail, opened: sql<number>`count(*)` })
      .from(usageEvents)
      .where(and(gte(usageEvents.occurredAt, since), sql`${usageEvents.kind} = 'lesson-open'`))
      .groupBy(usageEvents.detail)
      .orderBy(sql`count(*) desc`)
      .limit(10);
    const [totals] = await db
      .select({ people: sql<number>`count(distinct ${usageEvents.userId})` })
      .from(usageEvents)
      .where(gte(usageEvents.occurredAt, since));
    return c.json({ days, people: totals?.people ?? 0, perDay, topLessons });
  });

  return app;
}
