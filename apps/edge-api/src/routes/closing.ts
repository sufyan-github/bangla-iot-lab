import { and, eq, isNull, sql } from 'drizzle-orm';
import { Hono } from 'hono';
import { Type } from 'typebox';
import { approvedGuardian, requireUser } from '../auth/access';
import { closeAccount, mustHandOn } from '../auth/closing';
import { issueEmailToken, useEmailToken } from '../auth/email-tokens';
import { emailTry, passwordTry, withinLimit } from '../auth/limits';
import { verifyPassword } from '../auth/password';
import { audit, clearSessionCookie } from '../auth/session';
import type { AppEnv } from '../context';
import { users } from '../db/schema';
import { accountEmails } from '../emails';
import { later } from '../later';
import { body } from '../validate';
import { Email, Password } from './auth';
import { Username } from './individuals';

/**
 * Closing an account (D-100): by its own holder, or, for a learner's own
 * account, by the guardian who approved it. The routes of
 * apps/api/src/routes/closing.ts on Workers and D1.
 */
export function closingRoutes() {
  const app = new Hono<AppEnv>();

  /** Closes the signed-in account. A password, if the account has one, confirms it. */
  app.post('/me/close', async (c) => {
    const input = await body(
      c,
      Type.Object({ password: Type.Optional(Password) }, { additionalProperties: false }),
    );
    const who = await requireUser(c);
    const { db } = c.var;
    if (!(await passwordTry(db, who.userId)).allowed) {
      return c.json({ error: 'sign-in-paused' }, 429);
    }
    const blocked = await mustHandOn(db, who.userId);
    if (blocked) return c.json({ error: blocked }, 409);
    const [user] = await db
      .select({ passwordHash: users.passwordHash })
      .from(users)
      .where(eq(users.id, who.userId));
    if (
      user?.passwordHash &&
      !(input.password && (await verifyPassword(input.password, user.passwordHash)))
    ) {
      return c.json({ error: 'wrong-password' }, 401);
    }
    await closeAccount(db, who.userId);
    await audit(db, {
      actorId: who.userId,
      action: 'account.close-own',
      targetType: 'user',
      targetId: who.userId,
    });
    clearSessionCookie(c);
    return c.json({ ok: true });
  });

  /**
   * A guardian asks to close a learner's own account. When the sign-in name
   * and the guardian's email match the approval on record, a one-time link
   * goes to that email. The same answer whatever is found.
   */
  app.post('/auth/guardian-close', async (c) => {
    const input = await body(
      c,
      Type.Object({ username: Username, guardianEmail: Email }, { additionalProperties: false }),
    );
    const { db, config, mailer } = c.var;
    const username = input.username.toLowerCase();
    const guardianEmail = input.guardianEmail.trim().toLowerCase();
    if (!(await withinLimit(c, 'MAIL_LIMIT'))) return c.json({ error: 'too-many-tries' }, 429);
    if (!(await emailTry(db, guardianEmail))) return c.json({ error: 'asked-too-often' }, 429);
    const [learner] = await db
      .select({ id: users.id, displayName: users.displayName })
      .from(users)
      .where(
        and(
          sql`lower(${users.username}) = ${username}`,
          eq(users.kind, 'learner'),
          isNull(users.deactivatedAt),
        ),
      )
      .limit(1);
    const guardian = learner ? await approvedGuardian(db, learner.id) : null;
    if (learner && guardian?.email === guardianEmail) {
      await later(c, async () => {
        const token = await issueEmailToken(db, {
          userId: learner.id,
          purpose: 'close-account',
          email: guardianEmail,
        });
        const mail = accountEmails(config.webOrigin);
        await mailer.send(mail.close(guardianEmail, learner.displayName, username, token));
        await audit(db, {
          actorId: learner.id,
          action: 'account.guardian-close-asked',
          targetType: 'user',
          targetId: learner.id,
        });
      });
    }
    return c.json({ ok: true }, 202);
  });

  /** The guardian's close link: the learner's account is closed. */
  app.post('/auth/close-account', async (c) => {
    const input = await body(
      c,
      Type.Object(
        { token: Type.String({ minLength: 20, maxLength: 100 }) },
        { additionalProperties: false },
      ),
    );
    const { db } = c.var;
    const used = await useEmailToken(db, input.token, 'close-account');
    if (!used) return c.json({ error: 'link-not-working' }, 404);
    await closeAccount(db, used.userId);
    await audit(db, {
      actorId: used.userId,
      action: 'account.closed-by-guardian',
      targetType: 'user',
      targetId: used.userId,
    });
    return c.json({ ok: true });
  });

  return app;
}
