import { and, eq, gt, isNull } from 'drizzle-orm';
import type { Db } from '../db/client';
import type { EMAIL_TOKEN_PURPOSES } from '../db/schema';
import { emailTokens } from '../db/schema';
import { randomToken, sha256 } from './crypto';

/**
 * One-time links sent by email, as in apps/api: the token is 32 random bytes,
 * only its SHA-256 is stored, a new link cancels older ones for the same
 * account and purpose, and a link works once, before it expires.
 */
export type EmailTokenPurpose = (typeof EMAIL_TOKEN_PURPOSES)[number];

export const TOKEN_LIFETIME_MS: Record<EmailTokenPurpose, number> = {
  'verify-email': 48 * 60 * 60 * 1000,
  'approve-learner': 7 * 24 * 60 * 60 * 1000,
  'reset-password': 60 * 60 * 1000,
  'close-account': 24 * 60 * 60 * 1000,
};

export async function issueEmailToken(
  db: Db,
  entry: { userId: string; purpose: EmailTokenPurpose; email: string; lifetimeMs?: number },
): Promise<string> {
  const now = new Date();
  const token = randomToken();
  // Cancel the older links and make the new one together.
  await db.batch([
    db
      .update(emailTokens)
      .set({ usedAt: now })
      .where(
        and(
          eq(emailTokens.userId, entry.userId),
          eq(emailTokens.purpose, entry.purpose),
          isNull(emailTokens.usedAt),
        ),
      ),
    db.insert(emailTokens).values({
      userId: entry.userId,
      purpose: entry.purpose,
      email: entry.email,
      tokenHash: await sha256(token),
      expiresAt: new Date(now.getTime() + (entry.lifetimeMs ?? TOKEN_LIFETIME_MS[entry.purpose])),
    }),
  ]);
  return token;
}

/** The link's details while it still works, without using it up. */
export async function peekEmailToken(db: Db, token: string) {
  const [row] = await db
    .select({
      id: emailTokens.id,
      userId: emailTokens.userId,
      purpose: emailTokens.purpose,
      email: emailTokens.email,
    })
    .from(emailTokens)
    .where(
      and(
        eq(emailTokens.tokenHash, await sha256(token)),
        isNull(emailTokens.usedAt),
        gt(emailTokens.expiresAt, new Date()),
      ),
    )
    .limit(1);
  return row ?? null;
}

/**
 * Uses the link up, if it still works and is for this purpose. Two requests
 * with the same link cannot both succeed: only one update finds it unused.
 */
export async function useEmailToken(
  db: Db,
  token: string,
  purpose: EmailTokenPurpose,
): Promise<{ userId: string; email: string } | null> {
  const [row] = await db
    .update(emailTokens)
    .set({ usedAt: new Date() })
    .where(
      and(
        eq(emailTokens.tokenHash, await sha256(token)),
        eq(emailTokens.purpose, purpose),
        isNull(emailTokens.usedAt),
        gt(emailTokens.expiresAt, new Date()),
      ),
    )
    .returning({ userId: emailTokens.userId, email: emailTokens.email });
  return row ?? null;
}
