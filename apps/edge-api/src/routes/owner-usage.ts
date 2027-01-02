import { and, gte, sql } from 'drizzle-orm';
import { Hono } from 'hono';
import { requireOwner } from '../auth/access';
import type { AppEnv } from '../context';
import { usageEvents } from '../db/schema';

const DAY_MS = 24 * 60 * 60 * 1000;

/** The owner's half of usage (D-146): what people do in the lab, in totals. */
export function ownerUsageRoutes() {
  const app = new Hono<AppEnv>();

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
