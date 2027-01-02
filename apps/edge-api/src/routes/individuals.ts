import { normalisePhone } from '@banglalab/shared/phone';
import { and, eq, isNull, sql } from 'drizzle-orm';
import { Hono, type Context } from 'hono';
import { Type } from 'typebox';
import { approvedGuardian } from '../auth/access';
import { issueEmailToken, peekEmailToken, useEmailToken } from '../auth/email-tokens';
import { emailTry, forgetTries, withinLimit } from '../auth/limits';
import { hashPassword } from '../auth/password';
import { audit, endAllSessions, startSession } from '../auth/session';
import type { AppEnv } from '../context';
import type { Db } from '../db/client';
import { isUniqueViolation } from '../db/errors';
import { uuidv7 } from '../db/ids';
import { consentRecords, guardianLinks, users } from '../db/schema';
import { accountEmails } from '../emails';
import { later } from '../later';
import { tellPasswordChanged } from '../password-mail';
import { tellOwnersOfSchool } from '../school-mail';
import { body } from '../validate';
import { Email, Name, Password } from './auth';

/**
 * Accounts for people on their own, outside any school (D-096): the routes of
 * apps/api/src/routes/individuals.ts on Workers.
 *
 * - An adult signs up with an email and a password and opens the link sent to
 *   that email before they can sign in.
 * - A learner under 18 never gives an email: a sign-in name, a nickname and a
 *   password, and a guardian's email. The guardian's approval is the consent.
 *
 * Answers that would tell a stranger whether an email has an account are the
 * same either way; what differs goes by email to the owner of the address.
 */
export const INDIVIDUAL_LEARNER_POLICY_VERSION = 'individual-learner-2026-11';

/** Letters a-z, digits, dot, dash and underscore: easy to type on any keyboard. */
export const Username = Type.String({ pattern: '^[A-Za-z0-9][A-Za-z0-9._-]{2,23}$' });
/** A learner's nickname: letters of any script, digits, space, dot, dash, underscore. */
export const Pseudonym = Type.String({ pattern: '^[\\p{L}\\p{M}\\p{N} ._-]{2,24}$' });
const Token = Type.String({ minLength: 20, maxLength: 100 });
const Identifier = Type.String({ minLength: 3, maxLength: 254 });

const accepted = { ok: true } as const;

/** An account found by email (adults) or sign-in name (learners). */
async function findAccount(db: Db, identifier: string) {
  const value = identifier.trim().toLowerCase();
  const where = value.includes('@')
    ? sql`lower(${users.email}) = ${value}`
    : sql`lower(${users.username}) = ${value}`;
  const [user] = await db
    .select({
      id: users.id,
      kind: users.kind,
      email: users.email,
      username: users.username,
      displayName: users.displayName,
      emailVerifiedAt: users.emailVerifiedAt,
    })
    .from(users)
    .where(and(where, isNull(users.deactivatedAt)))
    .limit(1);
  return user ?? null;
}

async function pendingGuardian(db: Db, learnerId: string) {
  const [row] = await db
    .select({ email: guardianLinks.email })
    .from(guardianLinks)
    .where(
      and(
        eq(guardianLinks.learnerId, learnerId),
        isNull(guardianLinks.approvedAt),
        isNull(guardianLinks.revokedAt),
      ),
    )
    .limit(1);
  return row ?? null;
}

type Found = NonNullable<Awaited<ReturnType<typeof findAccount>>>;

/**
 * Sends again the email an account is waiting on before its first sign-in: the
 * adult's link to confirm their address, or the guardian's to approve.
 */
async function sendFirstLink(c: Context<AppEnv>, account: Found): Promise<void> {
  const { db, config, mailer } = c.var;
  const mail = accountEmails(config.webOrigin);
  if (account.kind === 'adult' && account.email) {
    const token = await issueEmailToken(db, {
      userId: account.id,
      purpose: 'verify-email',
      email: account.email,
    });
    return mailer.send(mail.verify(account.email, account.displayName, token));
  }
  const guardian = account.username ? await pendingGuardian(db, account.id) : null;
  if (!guardian) return;
  const token = await issueEmailToken(db, {
    userId: account.id,
    purpose: 'approve-learner',
    email: guardian.email,
  });
  await mailer.send(mail.approve(guardian.email, account.displayName, account.username!, token));
}

/** Says no to someone who has asked for too many emails; the same whoever the name is. */
async function mayAsk(c: Context<AppEnv>, who: string): Promise<Response | null> {
  if (!(await withinLimit(c, 'MAIL_LIMIT'))) return c.json({ error: 'too-many-tries' }, 429);
  if (!(await emailTry(c.var.db, who))) return c.json({ error: 'asked-too-often' }, 429);
  return null;
}

export function individualRoutes() {
  const app = new Hono<AppEnv>();

  /** An adult on their own: answered the same whether or not the email has an account. */
  app.post('/auth/register', async (c) => {
    const input = await body(
      c,
      Type.Object(
        {
          email: Email,
          password: Password,
          displayName: Name,
          adult: Type.Literal(true),
          // The page asks for it; a page kept open since before D-150 does not send it.
          phone: Type.Optional(Type.String({ maxLength: 30 })),
        },
        { additionalProperties: false },
      ),
    );
    const { db, config, mailer } = c.var;
    const mail = accountEmails(config.webOrigin);
    const email = input.email.trim().toLowerCase();
    const displayName = input.displayName.trim();
    const phone = input.phone === undefined ? null : normalisePhone(input.phone);
    if (input.phone !== undefined && phone === null) return c.json({ error: 'bad-phone' }, 400);
    const refused = await mayAsk(c, email);
    if (refused) return refused;
    // Before looking, so that the answer takes as long whoever is found (D-174).
    const passwordHash = await hashPassword(input.password, config.passwordRounds);
    const existing = await findAccount(db, email);
    if (existing) {
      await later(c, async () => {
        if (existing.emailVerifiedAt !== null) return mailer.send(mail.alreadyHave(email));
        // Signed up before and never confirmed: send the link again.
        const token = await issueEmailToken(db, {
          userId: existing.id,
          purpose: 'verify-email',
          email,
        });
        await mailer.send(mail.verify(email, existing.displayName, token));
      });
      return c.json(accepted, 202);
    }
    const userId = uuidv7();
    try {
      await db.insert(users).values({
        id: userId,
        kind: 'adult',
        email,
        passwordHash,
        displayName,
        phone,
      });
    } catch (error) {
      // Two sign-ups racing for one email: the second is told by email, as above.
      if (isUniqueViolation(error)) return c.json(accepted, 202);
      throw error;
    }
    await later(c, async () => {
      await audit(db, { actorId: userId, action: 'auth.register' });
      const token = await issueEmailToken(db, { userId, purpose: 'verify-email', email });
      await mailer.send(mail.verify(email, displayName, token));
    });
    return c.json(accepted, 202);
  });

  /** A learner under 18 on their own: no email of theirs, a guardian's to approve. */
  app.post('/auth/register-learner', async (c) => {
    const input = await body(
      c,
      Type.Object(
        { username: Username, pseudonym: Pseudonym, password: Password, guardianEmail: Email },
        { additionalProperties: false },
      ),
    );
    const { db, config, mailer } = c.var;
    const username = input.username.toLowerCase();
    const pseudonym = input.pseudonym.trim();
    const guardianEmail = input.guardianEmail.trim().toLowerCase();
    if (await findAccount(db, username)) return c.json({ error: 'username-taken' }, 409);
    const refused = await mayAsk(c, guardianEmail);
    if (refused) return refused;
    const learnerId = uuidv7();
    try {
      await db.batch([
        db.insert(users).values({
          id: learnerId,
          kind: 'learner',
          username,
          displayName: pseudonym,
          passwordHash: await hashPassword(input.password, config.passwordRounds),
        }),
        db.insert(guardianLinks).values({ learnerId, email: guardianEmail }),
      ]);
    } catch (error) {
      // Two sign-ups racing for one name: the unique index decides.
      if (isUniqueViolation(error)) return c.json({ error: 'username-taken' }, 409);
      throw error;
    }
    const token = await issueEmailToken(db, {
      userId: learnerId,
      purpose: 'approve-learner',
      email: guardianEmail,
    });
    await audit(db, { actorId: learnerId, action: 'auth.register-learner' });
    await mailer.send(
      accountEmails(config.webOrigin).approve(guardianEmail, pseudonym, username, token),
    );
    return c.json(accepted, 202);
  });

  /**
   * What an emailed link is for, so its page can say so before anything is
   * done. For a reset, `signInName` is what the browser hashes the new
   * password with: the adult's own email, or the learner's sign-in name.
   */
  app.post('/auth/email-link', async (c) => {
    const input = await body(c, Type.Object({ token: Token }, { additionalProperties: false }));
    const { db } = c.var;
    const link = await peekEmailToken(db, input.token);
    if (!link) return c.json({ error: 'link-not-working' }, 404);
    const [user] = await db
      .select({ displayName: users.displayName, username: users.username, email: users.email })
      .from(users)
      .where(eq(users.id, link.userId));
    return c.json({
      purpose: link.purpose,
      displayName: user!.displayName,
      username: link.purpose === 'verify-email' ? null : user!.username,
      signInName: link.purpose === 'reset-password' ? (user!.username ?? user!.email) : null,
    });
  });

  /** The adult opened their verification link: the account works, and they are signed in. */
  app.post('/auth/verify-email', async (c) => {
    const input = await body(
      c,
      Type.Object(
        { token: Token, keep: Type.Optional(Type.Boolean()) },
        { additionalProperties: false },
      ),
    );
    const { db } = c.var;
    const used = await useEmailToken(db, input.token, 'verify-email');
    if (!used) return c.json({ error: 'link-not-working' }, 404);
    await db.update(users).set({ emailVerifiedAt: new Date() }).where(eq(users.id, used.userId));
    await audit(db, { actorId: used.userId, action: 'auth.verify-email' });
    // Only now: a sign-up with someone else's address, or none, reaches no one (D-173).
    await later(c, () => tellOwnersOfSchool(c, used.userId));
    await startSession(c, used.userId, input.keep ?? false);
    return c.json({ ok: true });
  });

  /** The guardian approves a learner's own account: this is the consent. */
  app.post('/auth/approve-learner', async (c) => {
    const input = await body(c, Type.Object({ token: Token }, { additionalProperties: false }));
    const { db } = c.var;
    // Using the link up is the step only one request can win; the rest follows it.
    const used = await useEmailToken(db, input.token, 'approve-learner');
    if (!used) return c.json({ error: 'link-not-working' }, 404);
    await db.batch([
      db
        .update(guardianLinks)
        .set({ approvedAt: new Date() })
        .where(
          and(
            eq(guardianLinks.learnerId, used.userId),
            eq(guardianLinks.email, used.email),
            isNull(guardianLinks.revokedAt),
          ),
        ),
      db.insert(consentRecords).values({
        learnerId: used.userId,
        schoolId: null,
        scope: 'platform_use',
        grantedBy: 'guardian',
        policyVersion: INDIVIDUAL_LEARNER_POLICY_VERSION,
        // The guardian has no account; the learner's own account records it.
        recordedBy: used.userId,
      }),
    ]);
    await audit(db, {
      actorId: used.userId,
      action: 'auth.guardian-approved',
      targetType: 'user',
      targetId: used.userId,
    });
    return c.json({ ok: true });
  });

  /** Sends the verification or approval link again. The same answer whatever is found. */
  app.post('/auth/resend', async (c) => {
    const input = await body(
      c,
      Type.Object({ identifier: Identifier }, { additionalProperties: false }),
    );
    const refused = await mayAsk(c, input.identifier);
    if (refused) return refused;
    await later(c, async () => {
      const account = await findAccount(c.var.db, input.identifier);
      if (account && !account.emailVerifiedAt) await sendFirstLink(c, account);
    });
    return c.json(accepted, 202);
  });

  /**
   * A reset link: to the adult's email, or to the guardian who approved a
   * learner's account. The same answer, as quickly, whatever is found.
   */
  app.post('/auth/forgot-password', async (c) => {
    const input = await body(
      c,
      Type.Object({ identifier: Identifier }, { additionalProperties: false }),
    );
    const refused = await mayAsk(c, input.identifier);
    if (refused) return refused;
    await later(c, async () => {
      const { db, config, mailer } = c.var;
      const account = await findAccount(db, input.identifier);
      if (!account) return;
      await audit(db, { actorId: account.id, action: 'auth.forgot-password' });
      const guardian = account.email ? null : await approvedGuardian(db, account.id);
      const to = account.email ?? guardian?.email;
      // A learner whose guardian has not approved yet has no use for a password:
      // the guardian is asked again.
      if (!to) return sendFirstLink(c, account);
      const token = await issueEmailToken(db, {
        userId: account.id,
        purpose: 'reset-password',
        email: to,
      });
      const mail = accountEmails(config.webOrigin);
      await mailer.send(mail.reset(to, account.displayName, token, guardian !== null));
    });
    return c.json(accepted, 202);
  });

  /** A new password from a reset link. Every session ends; the person signs in again. */
  app.post('/auth/reset-password', async (c) => {
    const input = await body(
      c,
      Type.Object({ token: Token, password: Password }, { additionalProperties: false }),
    );
    const { db, config, mailer } = c.var;
    const passwordHash = await hashPassword(input.password, config.passwordRounds);
    const used = await useEmailToken(db, input.token, 'reset-password');
    if (!used) return c.json({ error: 'link-not-working' }, 404);
    const [user] = await db
      .update(users)
      .set({ passwordHash })
      .where(eq(users.id, used.userId))
      .returning({
        id: users.id,
        email: users.email,
        username: users.username,
        displayName: users.displayName,
        emailVerifiedAt: users.emailVerifiedAt,
      });
    await endAllSessions(db, used.userId);
    await audit(db, { actorId: used.userId, action: 'auth.reset-password' });
    await forgetTries(db, (user!.username ?? user!.email)!);
    // Whoever opened a link sent to this address has it: that confirms it too. Not
    // so for a link handed on by a person.
    const confirms = user!.emailVerifiedAt === null && used.email === user!.email;
    if (confirms) {
      await db.update(users).set({ emailVerifiedAt: new Date() }).where(eq(users.id, used.userId));
      await audit(db, { actorId: used.userId, action: 'auth.verify-email' });
    }
    await later(c, async () => {
      await tellPasswordChanged(db, mailer, config.webOrigin, user!);
      if (confirms) await tellOwnersOfSchool(c, used.userId);
    });
    return c.json({ ok: true });
  });

  return app;
}
