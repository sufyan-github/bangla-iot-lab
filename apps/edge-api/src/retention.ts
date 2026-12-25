import { sql } from 'drizzle-orm';
import type { Db } from './db/client';
import { dayOf } from './compile/allowance';
import {
  auditLogs,
  compileUse,
  progressEvents,
  projects,
  projectVersions,
  usageEvents,
} from './db/schema';

/**
 * The 7-day rule of D-146, run once a day by the Worker's cron trigger.
 *
 * For every account without paid time (paid_until empty or past), history
 * older than 7 days is deleted: usage records, lesson progress, circuits not
 * saved for 7 days, and the older saved versions of the circuits it keeps.
 * The account itself stays. A paid account keeps everything until its paid
 * time ends; then the same rule applies. The lab's owners (platform roles)
 * are left out, as their own use is testing the lab.
 *
 * It is all deletes in the database, so it fits the free plan's 10 ms of CPU.
 */
export const FREE_HISTORY_DAYS = 7;
const DAY_MS = 24 * 60 * 60 * 1000;

export interface RetentionCounts {
  usageEvents: number;
  progressEvents: number;
  projectVersions: number;
  projects: number;
}

export async function runRetention(db: Db, now: Date = new Date()): Promise<RetentionCounts> {
  const cutoff = now.getTime() - FREE_HISTORY_DAYS * DAY_MS;
  const nowMs = now.getTime();
  /** Accounts on the free use whose history the rule applies to. */
  const free = sql`(SELECT id FROM users WHERE (paid_until IS NULL OR paid_until <= ${nowMs}) AND platform_role IS NULL)`;
  const staleProjects = sql`(SELECT id FROM projects WHERE owner_id IN ${free} AND updated_at < ${cutoff})`;

  const results = await db.batch([
    db.delete(usageEvents).where(sql`user_id IN ${free} AND occurred_at < ${cutoff}`),
    db.delete(progressEvents).where(sql`learner_id IN ${free} AND occurred_at < ${cutoff}`),
    // Circuits not saved for a week go, with every version.
    db.delete(projectVersions).where(sql`project_id IN ${staleProjects}`),
    db.delete(projects).where(sql`id IN ${staleProjects}`),
    // Circuits still in use keep their newest version; older ones go after a week.
    db.delete(projectVersions).where(sql`
      created_at < ${cutoff}
      AND project_id IN (SELECT id FROM projects WHERE owner_id IN ${free})
      AND version < (SELECT max(v.version) FROM project_versions v WHERE v.project_id = project_versions.project_id)`),
    // Counts kept only for the limits, whoever's they are.
    db.delete(compileUse).where(sql`day < ${dayOf(cutoff)}`),
  ]);
  const changes = (i: number) => (results[i] as { meta?: { changes?: number } }).meta?.changes ?? 0;
  const counts: RetentionCounts = {
    usageEvents: changes(0),
    progressEvents: changes(1),
    projectVersions: changes(2) + changes(4),
    projects: changes(3),
  };
  // One audit entry holding the counts and nothing else, as the D-101 job writes.
  await db.insert(auditLogs).values({ action: 'retention.free-history', metadata: counts });
  return counts;
}
