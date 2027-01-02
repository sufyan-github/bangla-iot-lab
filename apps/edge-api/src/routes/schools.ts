import { and, asc, eq, gt, isNull, sql } from 'drizzle-orm';
import { Hono, type Context } from 'hono';
import { HTTPException } from 'hono/http-exception';
import { Type } from 'typebox';
import { holds, requireUser } from '../auth/access';
import { hashCode, makeCode } from '../auth/crypto';
import { HANDED_ON, issueEmailToken } from '../auth/email-tokens';
import { audit } from '../auth/session';
import type { AppEnv } from '../context';
import { uuidv7 } from '../db/ids';
import { classes, schoolMemberships, schools, teacherInvites, users } from '../db/schema';
import { later } from '../later';
import { tellOwnersOfSchool } from '../school-mail';
import { body } from '../validate';
import { Name } from './auth';

/** How long an invitation works. */
export const INVITE_DAYS = 7;
const RESET_LINK_MS = 24 * 60 * 60 * 1000;

/** What a teacher says of their school, here and when signing up. */
export const District = Type.Optional(Type.String({ maxLength: 60 }));

/**
 * A school's teachers, on Workers and D1. Who signs a school up is its admin,
 * and once the owner has approved it may invite other teachers with a code
 * that works once; nothing is emailed.
 */
export function schoolRoutes() {
  const app = new Hono<AppEnv>();

  for (const path of ['/schools', '/schools/*', '/invites/*']) {
    app.use(path, async (c, next) =>
      c.var.config.schoolsOpen ? next() : c.json({ error: 'not-found' }, 404),
    );
  }

  /** The signed-in admin of the school in the address, or a 401 or 403. */
  async function adminHere(c: Context<AppEnv>) {
    const who = await requireUser(c);
    const schoolId = c.req.param('id')!;
    if (!(await holds(c.var.db, who.userId, schoolId, 'school_admin'))) {
      throw new HTTPException(403, { res: Response.json({ error: 'not-an-admin-here' }) });
    }
    return { who, schoolId };
  }
  const note = (
    c: Context<AppEnv>,
    actorId: string,
    schoolId: string,
    action: string,
    targetType: string,
    targetId: string,
  ) => audit(c.var.db, { actorId, schoolId, action, targetType, targetId });

  /** The user's current roles in the school. */
  async function rolesIn(c: Context<AppEnv>, schoolId: string, userId: string) {
    const rows = await c.var.db
      .select({ role: schoolMemberships.role })
      .from(schoolMemberships)
      .where(
        and(
          eq(schoolMemberships.schoolId, schoolId),
          eq(schoolMemberships.userId, userId),
          isNull(schoolMemberships.endedAt),
        ),
      );
    return new Set(rows.map((row) => row.role));
  }

  /** An adult who has an account already asks for classes: their school waits for approval. */
  app.post('/schools', async (c) => {
    const input = await body(
      c,
      Type.Object({ schoolName: Name, district: District }, { additionalProperties: false }),
    );
    const who = await requireUser(c);
    const { db, config } = c.var;
    if (who.kind !== 'adult') return c.json({ error: 'adults-only' }, 403);
    const [already] = await db
      .select({ id: schoolMemberships.id })
      .from(schoolMemberships)
      .where(and(eq(schoolMemberships.userId, who.userId), isNull(schoolMemberships.endedAt)))
      .limit(1);
    if (already) return c.json({ error: 'already-in-school' }, 409);
    const schoolId = uuidv7();
    await db.batch([
      db.insert(schools).values({
        id: schoolId,
        name: input.schoolName.trim(),
        district: input.district?.trim() || null,
        status: config.schoolApproval === 'required' ? 'pending' : 'active',
      }),
      db.insert(schoolMemberships).values([
        { schoolId, userId: who.userId, role: 'school_admin' },
        { schoolId, userId: who.userId, role: 'teacher' },
      ]),
    ]);
    await note(c, who.userId, schoolId, 'school.ask', 'school', schoolId);
    await later(c, () => tellOwnersOfSchool(c, who.userId));
    return c.json({ schoolId }, 201);
  });

  /** The school's teachers and its open invitations. Admins only. */
  app.get('/schools/:id/teachers', async (c) => {
    const { schoolId } = await adminHere(c);
    const { db } = c.var;
    const teachers = await db
      .select({
        userId: users.id,
        displayName: users.displayName,
        admin: sql<number>`exists (select 1 from school_memberships a
          where a.school_id = ${schoolId} and a.user_id = ${users.id}
            and a.role = 'school_admin' and a.ended_at is null)`,
      })
      .from(schoolMemberships)
      .innerJoin(users, eq(users.id, schoolMemberships.userId))
      .where(
        and(
          eq(schoolMemberships.schoolId, schoolId),
          eq(schoolMemberships.role, 'teacher'),
          isNull(schoolMemberships.endedAt),
          isNull(users.deactivatedAt),
        ),
      )
      .orderBy(asc(schoolMemberships.createdAt));
    const invites = await db
      .select({ id: teacherInvites.id, expiresAt: teacherInvites.expiresAt })
      .from(teacherInvites)
      .where(
        and(
          eq(teacherInvites.schoolId, schoolId),
          isNull(teacherInvites.acceptedAt),
          isNull(teacherInvites.revokedAt),
          gt(teacherInvites.expiresAt, new Date()),
        ),
      )
      .orderBy(asc(teacherInvites.createdAt));
    return c.json({ teachers: teachers.map((x) => ({ ...x, admin: Boolean(x.admin) })), invites });
  });

  /** A new invitation. Its code is in this answer only. */
  app.post('/schools/:id/invites', async (c) => {
    const { who, schoolId } = await adminHere(c);
    const code = makeCode(3);
    const id = uuidv7();
    const expiresAt = new Date(Date.now() + INVITE_DAYS * 86_400_000);
    await c.var.db.insert(teacherInvites).values({
      id,
      schoolId,
      createdBy: who.userId,
      codeHash: await hashCode(code),
      expiresAt,
    });
    await note(c, who.userId, schoolId, 'school.invite', 'teacher_invite', id);
    return c.json({ id, code, expiresAt }, 201);
  });

  /** Withdraws an invitation nobody has used yet. */
  app.post('/schools/:id/invites/:invite/withdraw', async (c) => {
    const { who, schoolId } = await adminHere(c);
    const invite = c.req.param('invite');
    const withdrawn = await c.var.db
      .update(teacherInvites)
      .set({ revokedAt: new Date() })
      .where(
        and(
          eq(teacherInvites.id, invite),
          eq(teacherInvites.schoolId, schoolId),
          isNull(teacherInvites.acceptedAt),
          isNull(teacherInvites.revokedAt),
        ),
      )
      .returning({ id: teacherInvites.id });
    if (withdrawn.length === 0) return c.json({ error: 'no-such-invite' }, 404);
    await note(c, who.userId, schoolId, 'school.invite-withdrawn', 'teacher_invite', invite);
    return c.json({ ok: true });
  });

  /**
   * Takes a teacher out of the school. Their classes there pass to the admin
   * who removed them, so no class is left without a teacher. An admin cannot
   * be removed: the role is handed on first.
   */
  app.post('/schools/:id/teachers/:user/remove', async (c) => {
    const { who, schoolId } = await adminHere(c);
    const user = c.req.param('user');
    const roles = await rolesIn(c, schoolId, user);
    if (!roles.has('teacher')) return c.json({ error: 'no-such-teacher' }, 404);
    if (roles.has('school_admin')) return c.json({ error: 'admin-stays' }, 409);
    const { db } = c.var;
    await db.batch([
      db
        .update(schoolMemberships)
        .set({ endedAt: new Date() })
        .where(
          and(
            eq(schoolMemberships.schoolId, schoolId),
            eq(schoolMemberships.userId, user),
            isNull(schoolMemberships.endedAt),
          ),
        ),
      db
        .update(classes)
        .set({ teacherId: who.userId })
        .where(
          and(
            eq(classes.schoolId, schoolId),
            eq(classes.teacherId, user),
            isNull(classes.archivedAt),
          ),
        ),
    ]);
    await note(c, who.userId, schoolId, 'school.remove-teacher', 'user', user);
    return c.json({ ok: true });
  });

  /**
   * A one-time link for a teacher of the school to set a new password, for the
   * admin to hand on when email does not arrive (D-098). It works for 24 hours.
   */
  app.post('/schools/:id/teachers/:user/reset-link', async (c) => {
    const { who, schoolId } = await adminHere(c);
    const user = c.req.param('user');
    if (user === who.userId) return c.json({ error: 'use-change-password' }, 409);
    if (!(await rolesIn(c, schoolId, user)).has('teacher')) {
      return c.json({ error: 'no-such-teacher' }, 404);
    }
    const { db, config } = c.var;
    const [teacher] = await db
      .select({ platformRole: users.platformRole })
      .from(users)
      .where(eq(users.id, user));
    // The lab's owner may teach in a school too: its admin has no way into that account.
    if (teacher?.platformRole) return c.json({ error: 'protected-account' }, 409);
    const token = await issueEmailToken(db, {
      userId: user,
      purpose: 'reset-password',
      email: HANDED_ON,
      lifetimeMs: RESET_LINK_MS,
    });
    await note(c, who.userId, schoolId, 'school.teacher-reset-link', 'user', user);
    return c.json({ link: `${config.webOrigin}/account/reset#${token}` });
  });

  /** Hands the admin role to another teacher of the school; the admin stays a teacher. */
  app.post('/schools/:id/teachers/:user/make-admin', async (c) => {
    const { who, schoolId } = await adminHere(c);
    const user = c.req.param('user');
    if (user === who.userId) return c.json({ error: 'already-admin' }, 409);
    if (!(await rolesIn(c, schoolId, user)).has('teacher')) {
      return c.json({ error: 'no-such-teacher' }, 404);
    }
    const { db } = c.var;
    await db.batch([
      db
        .insert(schoolMemberships)
        .values({ schoolId, userId: user, role: 'school_admin' })
        .onConflictDoUpdate({
          target: [schoolMemberships.schoolId, schoolMemberships.userId, schoolMemberships.role],
          set: { endedAt: null },
        }),
      db
        .update(schoolMemberships)
        .set({ endedAt: new Date() })
        .where(
          and(
            eq(schoolMemberships.schoolId, schoolId),
            eq(schoolMemberships.userId, who.userId),
            eq(schoolMemberships.role, 'school_admin'),
          ),
        ),
    ]);
    await note(c, who.userId, schoolId, 'school.hand-on-admin', 'user', user);
    return c.json({ ok: true });
  });

  /** An adult with an account joins a school with an invitation's code. */
  app.post('/invites/accept', async (c) => {
    const input = await body(
      c,
      Type.Object(
        { code: Type.String({ minLength: 4, maxLength: 40 }) },
        { additionalProperties: false },
      ),
    );
    const who = await requireUser(c);
    if (who.kind !== 'adult') return c.json({ error: 'adults-only' }, 403);
    const { db } = c.var;
    const now = new Date();
    // Taking the code is the step only one request can win; the membership follows it.
    const [invite] = await db
      .update(teacherInvites)
      .set({ acceptedBy: who.userId, acceptedAt: now })
      .where(
        and(
          eq(teacherInvites.codeHash, await hashCode(input.code)),
          isNull(teacherInvites.acceptedAt),
          isNull(teacherInvites.revokedAt),
          gt(teacherInvites.expiresAt, now),
        ),
      )
      .returning({ id: teacherInvites.id, schoolId: teacherInvites.schoolId });
    if (!invite) return c.json({ error: 'no-such-invite' }, 404);
    await db
      .insert(schoolMemberships)
      .values({ schoolId: invite.schoolId, userId: who.userId, role: 'teacher' })
      .onConflictDoUpdate({
        target: [schoolMemberships.schoolId, schoolMemberships.userId, schoolMemberships.role],
        set: { endedAt: null },
      });
    await note(
      c,
      who.userId,
      invite.schoolId,
      'school.invite-accepted',
      'teacher_invite',
      invite.id,
    );
    return c.json({ schoolId: invite.schoolId });
  });

  return app;
}
