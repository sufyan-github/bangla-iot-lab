import { and, eq, gt, isNull, ne, sql } from 'drizzle-orm';
import { PREHASH_PATTERN } from '@banglalab/shared/password';
import { Hono } from 'hono';
import { Type } from 'typebox';
import { approvedGuardian, onOwnAccount, requireUser } from '../auth/access';
import { hashCode } from '../auth/crypto';
import { issueEmailToken } from '../auth/email-tokens';
import { emailTry, forgetTries, passwordTry, withinLimit } from '../auth/limits';
import { dummyHash, hashPassword, verifyPassword } from '../auth/password';
import {
  audit,
  clearSessionCookie,
  endAllSessions,
  endSession,
  signedIn,
  startSession,
} from '../auth/session';
import type { AppEnv } from '../context';
import { uuidv7 } from '../db/ids';
import {
  classEnrollments,
  classes,
  schoolMemberships,
  schools,
  sessions,
  teacherInvites,
  users,
} from '../db/schema';
import { accountEmails } from '../emails';
import { later } from '../later';
import { tellPasswordChanged } from '../password-mail';
import { body } from '../validate';

export const Email = Type.String({
  minLength: 3,
  maxLength: 254,
  pattern: '^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$',
});
/**
 * A password as the browser sends it: never the password itself, but its
 * 600,000-round PBKDF2 (packages/shared/src/password.ts). The page checks the
 * length of what was typed, as the server cannot.
 */
export const Password = Type.String({ pattern: PREHASH_PATTERN });
export const Name = Type.String({ minLength: 1, maxLength: 80 });

/**
 * Accounts for adults, sign-in and sign-out, and who is signed in: the routes
 * of apps/api/src/routes/auth.ts on Workers. D1 has no transactions that wait
 * on the Worker, so what must happen together is sent as one batch.
 */
export function authRoutes() {
  const app = new Hono<AppEnv>();

  /**
   * A teacher signs up with an email and a password, and either names their
   * school (becoming its admin) or gives the code a school's admin made.
   * Only while schools are open (D-158).
   */
  app.post('/auth/sign-up', async (c) => {
    if (!c.var.config.schoolsOpen) return c.json({ error: 'not-found' }, 404);
    const input = await body(
      c,
      Type.Object(
        {
          email: Email,
          password: Password,
          displayName: Name,
          schoolName: Type.Optional(Name),
          inviteCode: Type.Optional(Type.String({ minLength: 4, maxLength: 40 })),
          district: Type.Optional(Type.String({ maxLength: 60 })),
        },
        { additionalProperties: false },
      ),
    );
    const { db, config, mailer } = c.var;
    if ((input.schoolName === undefined) === (input.inviteCode === undefined)) {
      return c.json({ error: 'school-or-invite' }, 400);
    }
    const address = input.email.toLowerCase();
    if (!(await withinLimit(c, 'MAIL_LIMIT'))) return c.json({ error: 'too-many-tries' }, 429);
    if (!(await emailTry(db, address))) return c.json({ error: 'asked-too-often' }, 429);
    const mail = accountEmails(config.webOrigin);
    const now = new Date();
    // Said first, as it is the same for everyone: whether the invitation works.
    if (input.inviteCode !== undefined) {
      const [works] = await db
        .select({ id: teacherInvites.id })
        .from(teacherInvites)
        .where(
          and(
            eq(teacherInvites.codeHash, await hashCode(input.inviteCode)),
            isNull(teacherInvites.acceptedAt),
            isNull(teacherInvites.revokedAt),
            gt(teacherInvites.expiresAt, now),
          ),
        );
      if (!works) return c.json({ error: 'no-such-invite' }, 404);
    }
    const passwordHash = await hashPassword(input.password, config.passwordRounds);
    const taken = await db
      .select({ id: users.id, name: users.displayName, confirmed: users.emailVerifiedAt })
      .from(users)
      .where(sql`lower(${users.email}) = ${address}`)
      .limit(1);
    // Answered as any sign-up is; only the address's own holder is told (D-174).
    if (taken.length > 0) {
      const [holder] = taken;
      await later(c, async () => {
        if (holder!.confirmed) return mailer.send(mail.alreadyHave(address, true));
        const token = await issueEmailToken(db, {
          userId: holder!.id,
          purpose: 'verify-email',
          email: address,
        });
        await mailer.send(mail.verify(address, holder!.name, token));
      });
      return c.json({ ok: true, confirmEmail: true }, 202);
    }

    const userId = uuidv7();
    const newUser = db.insert(users).values({
      id: userId,
      kind: 'adult',
      email: address,
      passwordHash,
      displayName: input.displayName,
    });

    if (input.inviteCode !== undefined) {
      const codeHash = await hashCode(input.inviteCode);
      // The invitation is taken and the membership made only if it still works;
      // if it does not, the new account is removed again.
      const [, claimed] = await db.batch([
        newUser,
        db
          .update(teacherInvites)
          .set({ acceptedBy: userId, acceptedAt: now })
          .where(
            and(
              eq(teacherInvites.codeHash, codeHash),
              isNull(teacherInvites.acceptedAt),
              isNull(teacherInvites.revokedAt),
              gt(teacherInvites.expiresAt, now),
            ),
          )
          .returning({ schoolId: teacherInvites.schoolId }),
        db.insert(schoolMemberships).select(
          db
            .select({
              id: sql<string>`${uuidv7()}`.as('id'),
              schoolId: teacherInvites.schoolId,
              userId: sql<string>`${userId}`.as('user_id'),
              role: sql<'teacher'>`'teacher'`.as('role'),
              createdAt: sql<Date>`${now.getTime()}`.as('created_at'),
              endedAt: sql<null>`NULL`.as('ended_at'),
            })
            .from(teacherInvites)
            .where(
              and(eq(teacherInvites.codeHash, codeHash), eq(teacherInvites.acceptedBy, userId)),
            ),
        ),
      ]);
      if (claimed.length === 0) {
        await db.delete(users).where(eq(users.id, userId));
        return c.json({ error: 'no-such-invite' }, 404);
      }
    } else {
      const schoolId = uuidv7();
      await db.batch([
        newUser,
        db.insert(schools).values({
          id: schoolId,
          name: input.schoolName!,
          district: input.district || null,
          // A new school waits for the owner's approval, unless that is switched off.
          status: config.schoolApproval === 'required' ? 'pending' : 'active',
        }),
        db.insert(schoolMemberships).values([
          { schoolId, userId, role: 'school_admin' },
          { schoolId, userId, role: 'teacher' },
        ]),
      ]);
    }
    await audit(db, { actorId: userId, action: 'auth.sign-up' });
    // A teacher confirms their email before signing in, like any adult.
    await later(c, async () => {
      const token = await issueEmailToken(db, { userId, purpose: 'verify-email', email: address });
      await mailer.send(mail.verify(address, input.displayName, token));
    });
    return c.json({ ok: true, confirmEmail: true }, 202);
  });

  /**
   * Signs in with an email (adults) or a sign-in name (learners with their own
   * account), and a password. An adult must have confirmed their email, and a
   * learner's guardian must have approved the account (D-096, D-098).
   */
  app.post('/auth/sign-in', async (c) => {
    const input = await body(
      c,
      Type.Object(
        {
          identifier: Type.Optional(Type.String({ minLength: 3, maxLength: 254 })),
          email: Type.Optional(Email),
          password: Password,
          keep: Type.Optional(Type.Boolean()),
        },
        { additionalProperties: false },
      ),
    );
    const { db, config } = c.var;
    const identifier = (input.identifier ?? input.email ?? '').trim().toLowerCase();
    if (!identifier) return c.json({ error: 'bad-request' }, 400);
    if (
      !(await withinLimit(c, 'ACCOUNT_LIMIT', identifier)) ||
      !(await withinLimit(c, 'CONNECTION_LIMIT'))
    ) {
      return c.json({ error: 'too-many-tries' }, 429);
    }
    const attempt = await passwordTry(db, identifier);
    const byEmail = identifier.includes('@');
    const [user] = await db
      .select({
        id: users.id,
        kind: users.kind,
        passwordHash: users.passwordHash,
        emailVerifiedAt: users.emailVerifiedAt,
        suspendedAt: users.suspendedAt,
      })
      .from(users)
      .where(
        and(
          byEmail
            ? sql`lower(${users.email}) = ${identifier}`
            : sql`lower(${users.username}) = ${identifier}`,
          isNull(users.deactivatedAt),
        ),
      )
      .limit(1);
    if (!attempt.allowed) {
      if (attempt.first && user) {
        await audit(db, { actorId: user.id, action: 'auth.sign-in-paused' });
      }
      return c.json({ error: 'sign-in-paused' }, 429);
    }
    // Checked even when there is no such user, so the answer takes as long either way.
    const matches = await verifyPassword(
      input.password,
      user?.passwordHash ?? dummyHash(config.passwordRounds),
    );
    if (!user || !matches) {
      // After the answer: a wrong password for a real account takes no longer (D-174).
      if (user) {
        await later(c, () => audit(db, { actorId: user.id, action: 'auth.wrong-password' }));
      }
      return c.json({ error: 'wrong-email-or-password' }, 401);
    }
    await forgetTries(db, identifier);
    // Only after the right password, so these say nothing to someone guessing.
    if (user.suspendedAt !== null) return c.json({ error: 'account-suspended' }, 403);
    if (user.kind === 'adult' && user.emailVerifiedAt === null) {
      return c.json({ error: 'email-not-verified' }, 403);
    }
    if (user.kind === 'learner' && !(await approvedGuardian(db, user.id))) {
      return c.json({ error: 'awaiting-guardian' }, 403);
    }
    await audit(db, { actorId: user.id, action: 'auth.sign-in' });
    await startSession(c, user.id, input.keep ?? false);
    return c.json({ ok: true });
  });

  app.post('/auth/sign-out', async (c) => {
    const who = await signedIn(c);
    if (who) {
      await endSession(c.var.db, who.sessionId);
      await audit(c.var.db, { actorId: who.userId, action: 'auth.sign-out' });
    }
    clearSessionCookie(c);
    return c.json({ ok: true });
  });

  /** Signs this account out on every device, this one too. */
  app.post('/auth/sign-out-everywhere', async (c) => {
    const who = await requireUser(c);
    await endAllSessions(c.var.db, who.userId);
    await audit(c.var.db, { actorId: who.userId, action: 'auth.sign-out-everywhere' });
    clearSessionCookie(c);
    return c.json({ ok: true });
  });

  /** A new password, given the current one. Other devices are signed out. */
  app.post('/me/password', async (c) => {
    const input = await body(
      c,
      Type.Object({ current: Password, next: Password }, { additionalProperties: false }),
    );
    const who = await requireUser(c);
    const { db, config, mailer } = c.var;
    if (!(await passwordTry(db, who.userId)).allowed) {
      return c.json({ error: 'sign-in-paused' }, 429);
    }
    const [user] = await db
      .select({
        passwordHash: users.passwordHash,
        email: users.email,
        displayName: users.displayName,
      })
      .from(users)
      .where(eq(users.id, who.userId));
    if (!user?.passwordHash) return c.json({ error: 'no-password' }, 409);
    if (!(await verifyPassword(input.current, user.passwordHash))) {
      return c.json({ error: 'wrong-password' }, 401);
    }
    await db.batch([
      db
        .update(users)
        .set({ passwordHash: await hashPassword(input.next, config.passwordRounds) })
        .where(eq(users.id, who.userId)),
      db
        .update(sessions)
        .set({ revokedAt: new Date() })
        .where(
          and(
            eq(sessions.userId, who.userId),
            isNull(sessions.revokedAt),
            ne(sessions.id, who.sessionId),
          ),
        ),
    ]);
    await forgetTries(db, who.userId);
    await audit(db, { actorId: who.userId, action: 'auth.change-password' });
    await later(c, () =>
      tellPasswordChanged(db, mailer, config.webOrigin, { ...user, id: who.userId }),
    );
    return c.json({ ok: true });
  });

  /** Who is signed in, their roles in schools, and whether they have paid. */
  app.get('/me', async (c) => {
    const who = await signedIn(c);
    if (!who) return c.json({ error: 'signed-out' }, 401);
    const { db } = c.var;
    const roles = await db
      .select({
        schoolId: schools.id,
        schoolName: schools.name,
        role: schoolMemberships.role,
        schoolStatus: schools.status,
      })
      .from(schoolMemberships)
      .innerJoin(schools, eq(schools.id, schoolMemberships.schoolId))
      .where(
        and(
          eq(schoolMemberships.userId, who.userId),
          isNull(schoolMemberships.endedAt),
          isNull(schools.archivedAt),
        ),
      );
    const enrolled = await db
      .select({
        classId: classes.id,
        className: classes.name,
        grade: classes.grade,
        pseudonym: classEnrollments.pseudonym,
      })
      .from(classEnrollments)
      .innerJoin(classes, eq(classes.id, classEnrollments.classId))
      .where(
        and(
          eq(classEnrollments.learnerId, who.userId),
          isNull(classEnrollments.revokedAt),
          isNull(classes.archivedAt),
        ),
      );
    const ownAccount = who.kind === 'learner' && (await onOwnAccount(db, who.userId));
    const [details] = await db
      .select({ username: users.username, email: users.email, createdAt: users.createdAt })
      .from(users)
      .where(eq(users.id, who.userId));
    const paid = who.paidUntil !== null && who.paidUntil.getTime() > Date.now();
    return c.json({
      user: {
        id: who.userId,
        kind: who.kind,
        displayName: who.displayName,
        locale: who.locale,
        ownAccount,
        platformRole: who.platformRole,
        account:
          who.kind === 'adult'
            ? roles.length > 0
              ? 'staff'
              : 'individual'
            : ownAccount
              ? 'individual'
              : 'class',
        username: details?.username ?? null,
        /** What the browser hashes this account's password with (D-146). */
        signInName: details?.username ?? details?.email ?? null,
        /** When the account was made, for the profile (D-149). */
        memberSince: details?.createdAt ? details.createdAt.toISOString() : null,
        /** D-146: whether history is kept in full, and until when. */
        plan: paid ? 'paid' : 'free',
        paidUntil: paid ? who.paidUntil!.toISOString() : null,
      },
      schools: roles,
      classes: enrolled,
    });
  });

  return app;
}
