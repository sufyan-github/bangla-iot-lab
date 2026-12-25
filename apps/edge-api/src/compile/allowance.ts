import { sql } from 'drizzle-orm';
import type { Db } from '../db/client';
import { compileUse } from '../db/schema';

/**
 * How often one account may compile (D-154): the compiler is one small server
 * that builds one program at a time, and nobody may take it from the rest.
 */
export const COMPILES_PER_MINUTE = 10;
export const COMPILES_PER_DAY = 200;

/** The day in Bangladesh, as 2026-12-25. */
export const dayOf = (now: number) => new Date(now + 6 * 60 * 60 * 1000).toISOString().slice(0, 10);

export type Refusal = 'too-many-tries' | 'compile-day-limit';

/** Counts one more compile for this account, or says which limit it has met. */
export async function takeCompile(db: Db, userId: string, now: number): Promise<Refusal | null> {
  const day = dayOf(now);
  const minute = Math.floor(now / 60_000);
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
