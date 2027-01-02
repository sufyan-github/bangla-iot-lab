import { and, eq, gt, isNull } from 'drizzle-orm';
import type { Db } from '../db/client';
import type { EMAIL_TOKEN_PURPOSES } from '../db/schema';
import { emailTokens } from '../db/schema';
import { randomToken, sha256 } from './crypto';

/**
 * One-time links sent by email, as in apps/api: the token is 32 random bytes,
 * only its SHA-256 is stored, and a link works once, before it expires. Someone
 * who asks twice may open either email: using one link ends the others for the
 * same account and purpose (D-174).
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
  const token = randomToken();
  await db.insert(emailTokens).values({
    userId: entry.userId,
    purpose: entry.purpose,
    email: entry.email,
    tokenHash: await sha256(token),
    expiresAt: new Date(Date.now() + (entry.lifetimeMs ?? TOKEN_LIFETIME_MS[entry.purpose])),
  });
  return token;
}

/** In place of an address, for a link handed on by a person: it proves no email. */
export const HANDED_ON = 'handed-on';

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
  if (!row) return null;
  await db
    .update(emailTokens)
    .set({ usedAt: new Date() })
    .where(
      and(
        eq(emailTokens.userId, row.userId),
        eq(emailTokens.purpose, purpose),
        isNull(emailTokens.usedAt),
      ),
    );
  return row;
}
