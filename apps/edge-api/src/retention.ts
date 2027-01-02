import { sql } from 'drizzle-orm';
import { closing } from './auth/closing';
import type { Db } from './db/client';
import { dayOf } from './compile/allowance';
import {
  auditLogs,
  classEnrollments,
  compileUse,
  emailTokens,
  guardianLinks,
  progressEvents,
  projects,
  projectVersions,
  sessions,
  tries,
  usageEvents,
  users,
} from './db/schema';

/**
 * The daily cleaning, run by the Worker's cron trigger: the 7-day rule of
 * D-146, and what becomes of accounts that are closed or never came to be
 * (D-101, D-156; `cleanAccounts` below).
 *
 * For every account without paid time (paid_until empty or past), history
 * older than 7 days is deleted: usage records, lesson progress, and the older
 * saved versions of its circuits. Its five newest circuits are always kept,
 * those with an open link before the others, so that a link goes on working
 * (D-171); a circuit beyond those goes once it has not been saved for 7 days.
 * The account itself stays. A paid account keeps everything until its paid
 * time ends; then the same rule applies. The work of a learner in a class is
 * kept as long as the class runs (D-172). The lab's owners (platform roles)
 * are left out, as their own use is testing the lab.
 *
 * It is all deletes in the database, so it fits the free plan's 10 ms of CPU.
 */
export const FREE_HISTORY_DAYS = 7;
/** Circuits a free account keeps however old they are (D-171). */
export const FREE_KEPT_CIRCUITS = 5;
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
  const free = sql`(SELECT id FROM users WHERE (paid_until IS NULL OR paid_until <= ${nowMs}) AND platform_role IS NULL
    AND id NOT IN (SELECT e.learner_id FROM class_enrollments e JOIN classes c ON c.id = e.class_id
      WHERE e.revoked_at IS NULL AND c.archived_at IS NULL))`;
  /** Each account's circuits in the order they are worth keeping; a removed one is worth nothing. */
  const ranked = sql`(SELECT p.id, p.updated_at, row_number() OVER (
      PARTITION BY p.owner_id
      ORDER BY p.deleted_at IS NOT NULL,
        EXISTS (SELECT 1 FROM shares s WHERE s.project_id = p.id AND s.closed_at IS NULL) DESC,
        p.updated_at DESC
    ) AS place, p.deleted_at
    FROM projects p WHERE p.owner_id IN ${free})`;
  const staleProjects = sql`(SELECT id FROM ${ranked} WHERE updated_at < ${cutoff}
    AND (place > ${FREE_KEPT_CIRCUITS} OR deleted_at IS NOT NULL))`;

  const results = await db.batch([
    db.delete(usageEvents).where(sql`user_id IN ${free} AND occurred_at < ${cutoff}`),
    db.delete(progressEvents).where(sql`learner_id IN ${free} AND occurred_at < ${cutoff}`),
    // Circuits not saved for a week go, beyond the five kept; their versions and links go with them.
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

/** Days a closed account waits before what is personal in it is removed. */
export const CLOSED_ACCOUNT_DAYS = 30;
/** Days a sign-up may stay without its email confirmed, or a guardian's approval. */
export const UNFINISHED_SIGN_UP_DAYS = 30;
/** Days an emailed link or a session is kept after it ended. */
export const ENDED_DAYS = 30;

/**
 * What the lab no longer needs of people (D-101, D-156): sign-ups never
 * finished are closed, closed accounts are emptied after their waiting time,
 * and ended links and sessions go.
 *
 * An emptied account keeps its row, with nothing personal in it, as consents,
 * payments and the audit log point to it. Payments stay: they are the owner's
 * accounts, and hold no name or number.
 */
export async function cleanAccounts(db: Db, now: Date = new Date()) {
  const ago = (days: number) => now.getTime() - days * DAY_MS;
  const unfinished = sql`(SELECT u.id FROM users u WHERE u.deactivated_at IS NULL
    AND u.created_at < ${ago(UNFINISHED_SIGN_UP_DAYS)} AND u.platform_role IS NULL AND (
      (u.kind = 'adult' AND u.email_verified_at IS NULL)
      OR (u.kind = 'learner' AND u.username IS NOT NULL AND NOT EXISTS (
        SELECT 1 FROM guardian_links g WHERE g.learner_id = u.id AND g.approved_at IS NOT NULL))))`;
  const closedRows = await db.all<{ id: string }>(
    sql`SELECT id FROM users WHERE id IN ${unfinished}`,
  );
  if (closedRows.length > 0) await db.batch(closing(db, unfinished, now));

  const due = sql`(SELECT id FROM users WHERE deactivated_at < ${ago(CLOSED_ACCOUNT_DAYS)} AND erased_at IS NULL)`;
  const results = await db.batch([
    db
      .delete(projectVersions)
      .where(sql`project_id IN (SELECT id FROM projects WHERE owner_id IN ${due})`),
    db.delete(projects).where(sql`owner_id IN ${due}`),
    db.delete(progressEvents).where(sql`learner_id IN ${due}`),
    db.delete(usageEvents).where(sql`user_id IN ${due}`),
    db.delete(compileUse).where(sql`user_id IN ${due}`),
    db.delete(guardianLinks).where(sql`learner_id IN ${due}`),
    db.delete(emailTokens).where(sql`user_id IN ${due}`),
    db.delete(sessions).where(sql`user_id IN ${due}`),
    db.delete(classEnrollments).where(sql`learner_id IN ${due}`),
    db
      .update(users)
      .set({
        displayName: '',
        email: null,
        username: null,
        phone: null,
        passwordHash: null,
        signInKeyHash: null,
        emailVerifiedAt: null,
        erasedAt: now,
      })
      .where(sql`id IN ${due}`),
    db
      .delete(emailTokens)
      .where(sql`min(coalesce(used_at, expires_at), expires_at) < ${ago(ENDED_DAYS)}`),
    db
      .delete(sessions)
      .where(sql`min(coalesce(revoked_at, expires_at), expires_at) < ${ago(ENDED_DAYS)}`),
    db.delete(tries).where(sql`until < ${now.getTime()}`),
  ]);
  const erased = (results[9] as { meta?: { changes?: number } }).meta?.changes ?? 0;
  const counts = { closedUnfinished: closedRows.length, erasedAccounts: erased };
  await db.insert(auditLogs).values({ action: 'retention.accounts', metadata: counts });
  return counts;
}
