import { and, desc, eq, sql } from 'drizzle-orm';
import { Hono } from 'hono';
import { Type } from 'typebox';
import { requireOwner } from '../auth/access';
import { audit } from '../auth/session';
import type { AppEnv } from '../context';
import { paymentRequests, settings, users } from '../db/schema';
import { body } from '../validate';
import { PAYMENT_SETTING, PaymentSettings, paymentSettings } from './payments';

/** `months` calendar months after the later of now and the current paid time. */
export function extendPaidUntil(current: Date | null, months: number, now = new Date()): Date {
  const start = current && current.getTime() > now.getTime() ? current : now;
  const next = new Date(start.getTime());
  const day = next.getUTCDate();
  next.setUTCMonth(next.getUTCMonth() + months);
  // 31 January plus a month is the end of February, not 3 March.
  if (next.getUTCDate() !== day) next.setUTCDate(0);
  return next;
}

/** The owner's half of payments (D-146): checking them, and the number and prices. */
export function ownerPaymentRoutes() {
  const app = new Hono<AppEnv>();

  /** The owner's settings for payments. */
  app.get('/owner/payment-settings', async (c) => {
    await requireOwner(c);
    return c.json({ settings: await paymentSettings(c.var.db) });
  });

  app.put('/owner/payment-settings', async (c) => {
    const input = await body(c, PaymentSettings);
    const who = await requireOwner(c);
    const { db } = c.var;
    const months = input.prices.map((p) => p.months);
    if (new Set(months).size !== months.length) return c.json({ error: 'same-months-twice' }, 400);
    const value = { ...input, prices: [...input.prices].sort((a, b) => a.months - b.months) };
    await db
      .insert(settings)
      .values({ key: PAYMENT_SETTING, value, updatedBy: who.userId, updatedAt: new Date() })
      .onConflictDoUpdate({
        target: settings.key,
        set: { value, updatedBy: who.userId, updatedAt: new Date() },
      });
    await audit(db, { actorId: who.userId, action: 'payment.settings-changed' });
    return c.json({ ok: true });
  });

  /** Payment requests for the owner to check, waiting ones first. */
  app.get('/owner/payments', async (c) => {
    await requireOwner(c);
    const status = c.req.query('status');
    const { db } = c.var;
    const rows = await db
      .select({
        id: paymentRequests.id,
        trxId: paymentRequests.trxId,
        amount: paymentRequests.amount,
        months: paymentRequests.months,
        status: paymentRequests.status,
        note: paymentRequests.note,
        createdAt: paymentRequests.createdAt,
        decidedAt: paymentRequests.decidedAt,
        userId: users.id,
        displayName: users.displayName,
        email: users.email,
        username: users.username,
        paidUntil: users.paidUntil,
      })
      .from(paymentRequests)
      .innerJoin(users, eq(users.id, paymentRequests.userId))
      .where(
        status === 'pending' || status === 'approved' || status === 'refused'
          ? eq(paymentRequests.status, status)
          : undefined,
      )
      .orderBy(sql`${paymentRequests.status} = 'pending' desc`, desc(paymentRequests.createdAt))
      .limit(200);
    return c.json({ payments: rows });
  });

  /**
   * The owner found the TrxID in the bKash statement, for the right amount:
   * the account's paid time grows by the months paid for.
   */
  app.post('/owner/payments/:id/approve', async (c) => {
    const who = await requireOwner(c);
    const { db } = c.var;
    const [request] = await db
      .update(paymentRequests)
      .set({ status: 'approved', decidedBy: who.userId, decidedAt: new Date() })
      .where(and(eq(paymentRequests.id, c.req.param('id')), eq(paymentRequests.status, 'pending')))
      .returning({ userId: paymentRequests.userId, months: paymentRequests.months });
    if (!request) return c.json({ error: 'not-waiting' }, 409);
    const [user] = await db
      .select({ paidUntil: users.paidUntil })
      .from(users)
      .where(eq(users.id, request.userId));
    const paidUntil = extendPaidUntil(user?.paidUntil ?? null, request.months);
    await db.update(users).set({ paidUntil }).where(eq(users.id, request.userId));
    await audit(db, {
      actorId: who.userId,
      action: 'payment.approved',
      targetType: 'user',
      targetId: request.userId,
    });
    return c.json({ ok: true, paidUntil: paidUntil.toISOString() });
  });

  /** Not found in the statement, or the wrong amount: refused, with a note for the user. */
  app.post('/owner/payments/:id/refuse', async (c) => {
    const input = await body(
      c,
      Type.Object(
        { note: Type.String({ minLength: 1, maxLength: 300 }) },
        { additionalProperties: false },
      ),
    );
    const who = await requireOwner(c);
    const { db } = c.var;
    const [request] = await db
      .update(paymentRequests)
      .set({
        status: 'refused',
        decidedBy: who.userId,
        decidedAt: new Date(),
        note: input.note.trim(),
      })
      .where(and(eq(paymentRequests.id, c.req.param('id')), eq(paymentRequests.status, 'pending')))
      .returning({ userId: paymentRequests.userId });
    if (!request) return c.json({ error: 'not-waiting' }, 409);
    await audit(db, {
      actorId: who.userId,
      action: 'payment.refused',
      targetType: 'user',
      targetId: request.userId,
    });
    return c.json({ ok: true });
  });

  return app;
}
