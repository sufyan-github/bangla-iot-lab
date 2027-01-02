import { and, count, desc, eq, inArray, isNotNull, isNull, sql, type SQL } from 'drizzle-orm';
import { Hono, type Context } from 'hono';
import { requireOwner } from '../auth/access';
import { closeAccount, mustHandOn } from '../auth/closing';
import { HANDED_ON, issueEmailToken } from '../auth/email-tokens';
import { audit, endAllSessions } from '../auth/session';
import type { AppEnv } from '../context';
import type { Db } from '../db/client';
import {
  auditLogs,
  classEnrollments,
  classes,
  guardianLinks,
  schoolMemberships,
  schools,
  users,
} from '../db/schema';
import { later } from '../later';
import { tellSchoolApproved } from '../school-mail';

/**
 * The lab owner's panel (D-097): every school and every person, and the few
 * things only the owner may do to them. Only a platform admin may call these;
 * every change is written to the audit log with the owner as actor.
 *
 * What the owner sees is what running the lab needs, no more: names, emails of
 * adults, whether an email is confirmed; for learners, their nickname, their
 * own sign-in name if they have one, and whether a guardian approved. A
 * guardian's email is shown only in part.
 */
const PAGE = 50;
/** A reset link the owner hands on by hand works this long. */
const OWNER_RESET_MS = 24 * 60 * 60 * 1000;

/** "ma@example.test" as "m…@example.test": enough to recognise, not to copy. */
function maskEmail(email: string): string {
  const [name, domain] = email.split('@');
  return `${name!.slice(0, 1)}…@${domain}`;
}

/** Query values: a search of at most 80 characters, and a page offset. */
function listQuery(c: Context<AppEnv>) {
  const q = (c.req.query('q') ?? '').slice(0, 80).trim();
  const offset = Math.min(Math.max(Number(c.req.query('offset') ?? 0) || 0, 0), 100_000);
  return { q, offset };
}

/** Accounts the panel never suspends or closes: the owner's own, and other owners'. */
async function protectedAccount(db: Db, ownerId: string, userId: string) {
  if (ownerId === userId) return true;
  const [row] = await db
    .select({ role: users.platformRole })
    .from(users)
    .where(eq(users.id, userId));
  return row?.role === 'platform_admin';
}

/**
 * The lab office's routes of apps/api/src/routes/owner.ts on Workers and D1.
 * SQLite has the same aggregate filters and window counts; `like` is already
 * case-blind for Latin letters, as `ilike` was.
 */
export function ownerRoutes() {
  const app = new Hono<AppEnv>();

  app.get('/owner/overview', async (c) => {
    await requireOwner(c);
    const { db } = c.var;
    const schoolRows = await db
      .select({
        status: schools.status,
        closed: sql<number>`${schools.archivedAt} is not null`,
        n: count(),
      })
      .from(schools)
      .groupBy(schools.status, sql`${schools.archivedAt} is not null`);
    const staffIds = sql`(select distinct user_id from school_memberships where ended_at is null)`;
    const weekAgo = Date.now() - 7 * 24 * 60 * 60 * 1000;
    const nowMs = Date.now();
    const [people] = await db
      .select({
        staff: sql<number>`count(*) filter (where ${users.kind} = 'adult' and ${users.id} in ${staffIds})`,
        adults: sql<number>`count(*) filter (where ${users.kind} = 'adult' and ${users.id} not in ${staffIds})`,
        ownLearners: sql<number>`count(*) filter (where ${users.kind} = 'learner' and ${users.username} is not null)`,
        classLearners: sql<number>`count(*) filter (where ${users.kind} = 'learner' and ${users.username} is null)`,
        suspended: sql<number>`count(*) filter (where ${users.suspendedAt} is not null)`,
        newThisWeek: sql<number>`count(*) filter (where ${users.createdAt} > ${weekAgo})`,
        /** D-146: accounts with paid time now. */
        paid: sql<number>`count(*) filter (where ${users.paidUntil} > ${nowMs})`,
      })
      .from(users)
      .where(isNull(users.deactivatedAt));
    const tally = { pending: 0, active: 0, suspended: 0, closed: 0 };
    for (const row of schoolRows) {
      if (row.closed) tally.closed += Number(row.n);
      else tally[row.status] += Number(row.n);
    }
    return c.json({ schools: tally, people });
  });

  app.get('/owner/schools', async (c) => {
    await requireOwner(c);
    const { db } = c.var;
    const { q, offset } = listQuery(c);
    const status = c.req.query('status');
    const where: SQL[] = [];
    if (q) where.push(sql`${schools.name} like ${`%${q}%`}`);
    if (status === 'closed') where.push(isNotNull(schools.archivedAt));
    else if (status === 'pending' || status === 'active' || status === 'suspended') {
      where.push(and(eq(schools.status, status), isNull(schools.archivedAt))!);
    }
    const rows = await db
      .select({
        id: schools.id,
        name: schools.name,
        district: schools.district,
        status: schools.status,
        closedAt: schools.archivedAt,
        createdAt: schools.createdAt,
        total: sql<number>`count(*) over ()`,
      })
      .from(schools)
      .where(where.length ? and(...where) : undefined)
      .orderBy(desc(schools.createdAt))
      .limit(PAGE)
      .offset(offset);
    const ids = rows.map((row) => row.id);
    const staff = ids.length
      ? await db
          .select({
            schoolId: schoolMemberships.schoolId,
            role: schoolMemberships.role,
            name: users.displayName,
            email: users.email,
            confirmedAt: users.emailVerifiedAt,
          })
          .from(schoolMemberships)
          .innerJoin(users, eq(users.id, schoolMemberships.userId))
          .where(and(inArray(schoolMemberships.schoolId, ids), isNull(schoolMemberships.endedAt)))
      : [];
    const classCounts = ids.length
      ? await db
          .select({
            schoolId: classes.schoolId,
            classes: sql<number>`count(distinct ${classes.id})`,
            learners: sql<number>`count(distinct ${classEnrollments.learnerId}) filter (where ${classEnrollments.revokedAt} is null)`,
          })
          .from(classes)
          .leftJoin(classEnrollments, eq(classEnrollments.classId, classes.id))
          .where(and(inArray(classes.schoolId, ids), isNull(classes.archivedAt)))
          .groupBy(classes.schoolId)
      : [];
    return c.json({
      total: rows[0]?.total ?? 0,
      limit: PAGE,
      schools: rows.map(({ total: _total, ...row }) => {
        const counts = classCounts.find((x) => x.schoolId === row.id);
        const members = staff.filter((m) => m.schoolId === row.id);
        return {
          ...row,
          teachers: members.filter((m) => m.role === 'teacher').length,
          admins: members
            .filter((m) => m.role === 'school_admin')
            .map((m) => ({ name: m.name, email: m.email, confirmed: m.confirmedAt !== null })),
          classes: counts?.classes ?? 0,
          learners: counts?.learners ?? 0,
        };
      }),
    });
  });

  /** Start, suspend, close or reopen a school. */
  app.post('/owner/schools/:id/:action', async (c) => {
    const owner = await requireOwner(c);
    const { db } = c.var;
    const id = c.req.param('id');
    const action = c.req.param('action');
    const change =
      action === 'activate'
        ? { status: 'active' as const }
        : action === 'suspend'
          ? { status: 'suspended' as const }
          : action === 'close'
            ? { archivedAt: new Date() }
            : action === 'reopen'
              ? { archivedAt: null, status: 'active' as const }
              : null;
    if (!change) return c.json({ error: 'bad-request' }, 400);
    const [before] = await db
      .select({ status: schools.status })
      .from(schools)
      .where(eq(schools.id, id));
    const [changed] = await db
      .update(schools)
      .set(change)
      .where(eq(schools.id, id))
      .returning({ id: schools.id });
    if (!changed) return c.json({ error: 'no-such-school' }, 404);
    await audit(db, {
      actorId: owner.userId,
      schoolId: id,
      action: `owner.school-${action}`,
      targetType: 'school',
      targetId: id,
    });
    // Its first approval only, not each time it is started again.
    if (before?.status === 'pending' && change.status === 'active') {
      await later(c, () => tellSchoolApproved(c, id));
    }
    return c.json({ ok: true });
  });

  app.get('/owner/people', async (c) => {
    await requireOwner(c);
    const { db } = c.var;
    const { q, offset } = listQuery(c);
    const kind = c.req.query('kind');
    const status = c.req.query('status');
    const staffIds = sql`(select distinct user_id from school_memberships where ended_at is null)`;
    const where: SQL[] = [];
    if (q) {
      const like = `%${q}%`;
      where.push(
        sql`(${users.displayName} like ${like} or ${users.email} like ${like} or ${users.username} like ${like} or ${users.phone} like ${like})`,
      );
    }
    if (kind === 'staff') where.push(sql`${users.kind} = 'adult' and ${users.id} in ${staffIds}`);
    if (kind === 'individual')
      where.push(sql`${users.kind} = 'adult' and ${users.id} not in ${staffIds}`);
    if (kind === 'learner')
      where.push(sql`${users.kind} = 'learner' and ${users.username} is not null`);
    if (kind === 'class') where.push(sql`${users.kind} = 'learner' and ${users.username} is null`);
    /** D-146: people with paid time now. */
    if (kind === 'paid') where.push(sql`${users.paidUntil} > ${Date.now()}`);
    if (status === 'suspended') where.push(isNotNull(users.suspendedAt));
    if (status === 'closed') where.push(isNotNull(users.deactivatedAt));
    else where.push(isNull(users.deactivatedAt));
    const rows = await db
      .select({
        id: users.id,
        kind: users.kind,
        displayName: users.displayName,
        email: users.email,
        emailVerified: sql<number>`${users.emailVerifiedAt} is not null`,
        username: users.username,
        phone: users.phone,
        platformRole: users.platformRole,
        createdAt: users.createdAt,
        suspendedAt: users.suspendedAt,
        closedAt: users.deactivatedAt,
        paidUntil: users.paidUntil,
        staff: sql<number>`${users.id} in ${staffIds}`,
        total: sql<number>`count(*) over ()`,
      })
      .from(users)
      .where(and(...where))
      .orderBy(desc(users.createdAt))
      .limit(PAGE)
      .offset(offset);
    const ids = rows.map((row) => row.id);
    const memberships = ids.length
      ? await db
          .select({
            userId: schoolMemberships.userId,
            school: schools.name,
            role: schoolMemberships.role,
          })
          .from(schoolMemberships)
          .innerJoin(schools, eq(schools.id, schoolMemberships.schoolId))
          .where(and(inArray(schoolMemberships.userId, ids), isNull(schoolMemberships.endedAt)))
      : [];
    const enrolled = ids.length
      ? await db
          .select({ learnerId: classEnrollments.learnerId, n: count() })
          .from(classEnrollments)
          .where(and(inArray(classEnrollments.learnerId, ids), isNull(classEnrollments.revokedAt)))
          .groupBy(classEnrollments.learnerId)
      : [];
    const guardians = ids.length
      ? await db
          .select({
            learnerId: guardianLinks.learnerId,
            email: guardianLinks.email,
            approved: sql<number>`${guardianLinks.approvedAt} is not null`,
          })
          .from(guardianLinks)
          .where(and(inArray(guardianLinks.learnerId, ids), isNull(guardianLinks.revokedAt)))
      : [];
    return c.json({
      total: rows[0]?.total ?? 0,
      limit: PAGE,
      people: rows.map(({ total: _total, staff, emailVerified, ...row }) => {
        const guardian = guardians.find((g) => g.learnerId === row.id);
        return {
          ...row,
          emailVerified: Boolean(emailVerified),
          account:
            row.kind === 'adult'
              ? staff
                ? 'staff'
                : 'individual'
              : row.username
                ? 'individual'
                : 'class',
          schools: memberships
            .filter((m) => m.userId === row.id)
            .map((m) => ({ school: m.school, role: m.role })),
          classes: enrolled.find((e) => e.learnerId === row.id)?.n ?? 0,
          guardian: guardian
            ? { email: maskEmail(guardian.email), approved: Boolean(guardian.approved) }
            : null,
        };
      }),
    });
  });

  /** Suspend, restore or close an account, or make a reset link; never an owner's account. */
  app.post('/owner/people/:id/:action', async (c) => {
    const owner = await requireOwner(c);
    const { db, config } = c.var;
    const id = c.req.param('id');
    const action = c.req.param('action');
    if (!['suspend', 'restore', 'close', 'reset-link'].includes(action)) {
      return c.json({ error: 'bad-request' }, 400);
    }
    const [person] = await db
      .select({
        id: users.id,
        kind: users.kind,
        email: users.email,
        username: users.username,
        closedAt: users.deactivatedAt,
      })
      .from(users)
      .where(eq(users.id, id));
    if (!person) return c.json({ error: 'no-such-person' }, 404);
    if (person.closedAt !== null) return c.json({ error: 'account-closed' }, 409);

    if (action === 'reset-link') {
      // A link for the owner to hand on by hand: to an adult, or to a learner's guardian.
      if (person.kind === 'learner' && !person.username) {
        return c.json({ error: 'class-learner' }, 409);
      }
      const token = await issueEmailToken(db, {
        userId: person.id,
        purpose: 'reset-password',
        email: HANDED_ON,
        lifetimeMs: OWNER_RESET_MS,
      });
      await audit(db, {
        actorId: owner.userId,
        action: 'owner.reset-link',
        targetType: 'user',
        targetId: id,
      });
      return c.json({
        link: `${config.webOrigin}/account/reset#${token}`,
        expiresAt: new Date(Date.now() + OWNER_RESET_MS).toISOString(),
      });
    }

    if (await protectedAccount(db, owner.userId, id)) {
      return c.json({ error: 'protected-account' }, 409);
    }
    const now = new Date();
    if (action === 'suspend') {
      await db.update(users).set({ suspendedAt: now }).where(eq(users.id, id));
    } else if (action === 'restore') {
      await db.update(users).set({ suspendedAt: null }).where(eq(users.id, id));
    } else {
      // The one in charge of a school hands it on first, as when closing one's own (D-100).
      const blocked = await mustHandOn(db, id);
      if (blocked) return c.json({ error: blocked }, 409);
      await closeAccount(db, id);
    }
    if (action === 'suspend') await endAllSessions(db, id);
    await audit(db, {
      actorId: owner.userId,
      action: `owner.${action}`,
      targetType: 'user',
      targetId: id,
    });
    return c.json({ ok: true });
  });

  /** The latest things done, newest first. Identifiers only. */
  app.get('/owner/activity', async (c) => {
    await requireOwner(c);
    const rows = await c.var.db
      .select({
        at: auditLogs.occurredAt,
        action: auditLogs.action,
        actor: users.displayName,
        targetType: auditLogs.targetType,
        targetId: auditLogs.targetId,
        school: schools.name,
      })
      .from(auditLogs)
      .leftJoin(users, eq(users.id, auditLogs.actorId))
      .leftJoin(schools, eq(schools.id, auditLogs.schoolId))
      .orderBy(desc(auditLogs.occurredAt))
      .limit(100);
    return c.json({ entries: rows });
  });

  return app;
}
