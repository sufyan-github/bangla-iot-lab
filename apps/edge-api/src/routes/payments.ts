import { and, desc, eq, sql } from 'drizzle-orm';
import { Hono } from 'hono';
import { Type, type Static } from 'typebox';
import { requireUser } from '../auth/access';
import { audit } from '../auth/session';
import type { AppEnv } from '../context';
import type { Db } from '../db/client';
import { isUniqueViolation } from '../db/errors';
import { paymentRequests, settings } from '../db/schema';
import { body } from '../validate';

/**
 * Paying for the lab by bKash, checked by hand (D-146). The pay page shows the
 * owner's bKash number and prices; the user sends money with bKash's Send
 * Money and types the transaction ID (TrxID). The owner checks it against the
 * bKash statement in the lab office, and approves it, which extends the
 * account's paid time, or refuses it with a note.
 *
 * The bKash number and prices are settings the owner enters in the lab office,
 * kept in the database, never in the repository.
 */
export const PAYMENT_SETTING = 'payment';

const Price = Type.Object(
  {
    months: Type.Integer({ minimum: 1, maximum: 24 }),
    /** In taka. */
    amount: Type.Integer({ minimum: 1, maximum: 100_000 }),
  },
  { additionalProperties: false },
);
export const PaymentSettings = Type.Object(
  {
    /** The bKash account money is sent to: 01 and 9 more digits. */
    bkashNumber: Type.String({ pattern: '^01[3-9][0-9]{8}$' }),
    prices: Type.Array(Price, { minItems: 1, maxItems: 6 }),
    /** Off: the pay page says payments are not open yet. */
    open: Type.Boolean(),
  },
  { additionalProperties: false },
);
export type PaymentSettings = Static<typeof PaymentSettings>;

/** bKash transaction IDs are 10 capital letters and digits. */
const TrxId = Type.String({ pattern: '^\\s*[A-Za-z0-9]{8,12}\\s*$' });

export async function paymentSettings(db: Db): Promise<PaymentSettings | null> {
  const [row] = await db.select().from(settings).where(eq(settings.key, PAYMENT_SETTING));
  return (row?.value as PaymentSettings | undefined) ?? null;
}

export function paymentRoutes() {
  const app = new Hono<AppEnv>();

  /** What the pay page shows: where to send money, the prices, and this account's requests. */
  app.get('/payments', async (c) => {
    const who = await requireUser(c);
    const { db } = c.var;
    const setup = await paymentSettings(db);
    const mine = await db
      .select({
        id: paymentRequests.id,
        trxId: paymentRequests.trxId,
        amount: paymentRequests.amount,
        months: paymentRequests.months,
        status: paymentRequests.status,
        note: paymentRequests.note,
        createdAt: paymentRequests.createdAt,
        decidedAt: paymentRequests.decidedAt,
      })
      .from(paymentRequests)
      .where(eq(paymentRequests.userId, who.userId))
      .orderBy(desc(paymentRequests.createdAt))
      .limit(20);
    const paid = who.paidUntil !== null && who.paidUntil.getTime() > Date.now();
    return c.json({
      open: setup?.open ?? false,
      bkashNumber: setup?.open ? setup.bkashNumber : null,
      prices: setup?.open ? setup.prices : [],
      plan: paid ? 'paid' : 'free',
      paidUntil: paid ? who.paidUntil!.toISOString() : null,
      requests: mine,
    });
  });

  /** After sending money: the TrxID and which price it was for. */
  app.post('/payments', async (c) => {
    const input = await body(
      c,
      Type.Object(
        { trxId: TrxId, months: Type.Integer({ minimum: 1, maximum: 24 }) },
        { additionalProperties: false },
      ),
    );
    const who = await requireUser(c);
    const { db } = c.var;
    const setup = await paymentSettings(db);
    if (!setup?.open) return c.json({ error: 'payments-closed' }, 409);
    const price = setup.prices.find((p) => p.months === input.months);
    if (!price) return c.json({ error: 'no-such-price' }, 400);
    const waiting = await db
      .select({ n: sql<number>`count(*)` })
      .from(paymentRequests)
      .where(and(eq(paymentRequests.userId, who.userId), eq(paymentRequests.status, 'pending')));
    // A few waiting at once is plenty; more is a mistake or someone guessing IDs.
    if ((waiting[0]?.n ?? 0) >= 3) return c.json({ error: 'too-many-waiting' }, 429);
    const trxId = input.trxId.trim().toUpperCase();
    try {
      await db.insert(paymentRequests).values({
        userId: who.userId,
        trxId,
        amount: price.amount,
        months: price.months,
      });
    } catch (error) {
      if (isUniqueViolation(error)) {
        return c.json({ error: 'trx-already-used' }, 409);
      }
      throw error;
    }
    await audit(db, { actorId: who.userId, action: 'payment.requested' });
    return c.json({ ok: true }, 202);
  });

  return app;
}
