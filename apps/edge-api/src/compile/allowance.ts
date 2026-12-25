import { eq, sql } from 'drizzle-orm';
import type { Db } from '../db/client';
import { compileMonths, compileUse } from '../db/schema';

/**
 * How much the lab compiles (D-154): a limit for each account, so one person
 * cannot take the compiler from the rest, and one for the whole lab, well
 * inside what Google gives free each month, so there is no bill to pay.
 */
export const COMPILES_PER_MINUTE = 10;
export const COMPILES_PER_DAY = 200;

/** The day in Bangladesh, as 2026-12-25; its first seven letters are the month. */
export const dayOf = (now: number) => new Date(now + 6 * 60 * 60 * 1000).toISOString().slice(0, 10);

export type Refusal = 'too-many-tries' | 'compile-day-limit' | 'compile-month-limit';

/** Counts one more compile for this account, or says which limit it has met. */
export async function takeCompile(
  db: Db,
  userId: string,
  monthSeconds: number,
  now: number,
): Promise<Refusal | null> {
  const day = dayOf(now);
  const minute = Math.floor(now / 60_000);
  const [month] = await db
    .select({ ms: compileMonths.ms })
    .from(compileMonths)
    .where(eq(compileMonths.month, day.slice(0, 7)));
  if ((month?.ms ?? 0) >= monthSeconds * 1000) return 'compile-month-limit';
  const [use] = await db
    .insert(compileUse)
    .values({ userId, day, jobs: 1, minute, minuteJobs: 1 })
    .onConflictDoUpdate({
      target: [compileUse.userId, compileUse.day],
      set: {
        jobs: sql`${compileUse.jobs} + 1`,
        minuteJobs: sql`CASE WHEN ${compileUse.minute} = ${minute} THEN ${compileUse.minuteJobs} + 1 ELSE 1 END`,
        minute,
      },
    })
    .returning();
  if (use!.jobs > COMPILES_PER_DAY) return 'compile-day-limit';
  if (use!.minuteJobs > COMPILES_PER_MINUTE) return 'too-many-tries';
  return null;
}

/** Adds the time a compile took to the month's. Google counts in tenths of a second, upwards. */
export async function addCompileTime(db: Db, took: number, now: number): Promise<void> {
  const ms = Math.ceil(Math.max(took, 1) / 100) * 100;
  await db
    .insert(compileMonths)
    .values({ month: dayOf(now).slice(0, 7), jobs: 1, ms })
    .onConflictDoUpdate({
      target: compileMonths.month,
      set: { jobs: sql`${compileMonths.jobs} + 1`, ms: sql`${compileMonths.ms} + ${ms}` },
    });
}
