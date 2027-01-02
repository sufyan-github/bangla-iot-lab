import { Hono } from 'hono';
import { Type } from 'typebox';
import { requireUser } from '../auth/access';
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

  return app;
}
