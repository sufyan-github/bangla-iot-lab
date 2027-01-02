import { and, eq, isNull, sql } from 'drizzle-orm';
import { Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { Type } from 'typebox';
import { requireUser } from '../auth/access';
import { makeCode, normaliseCode } from '../auth/crypto';
import type { AppEnv } from '../context';
import type { Db } from '../db/client';
import { isUniqueViolation } from '../db/errors';
import { projects, shares, users } from '../db/schema';
import { body } from '../validate';
import { MAX_DOCUMENT_BYTES, ProjectDocument, own } from './projects';

/**
 * Links to circuits (D-171): anyone with the link sees a copy of the circuit
 * as it was when shared, and may run it without an account. The code in the
 * link cannot be guessed (8 characters of 31), and nothing lists the links.
 *
 * Only its maker can share a circuit, change what the link shows or close it.
 * A link stops with its circuit, and with its maker's account when that is
 * closed or suspended. A learner's name is never shown.
 */
const CODE = /^[2-9A-HJKMNP-Z]{8}$/;

const about = (row: typeof shares.$inferSelect) => ({
  code: row.code,
  copy: row.allowCopy,
  name: row.showName,
  updatedAt: row.updatedAt,
});

async function openShare(db: Db, projectId: string) {
  const [row] = await db
    .select()
    .from(shares)
    .where(and(eq(shares.projectId, projectId), isNull(shares.closedAt)))
    .limit(1);
  return row ?? null;
}

export function shareRoutes() {
  const app = new Hono<AppEnv>();

  /** The circuit's open link, or null. */
  app.get('/projects/:id/share', async (c) => {
    const who = await requireUser(c);
    const { db } = c.var;
    const project = await own(db, who.userId, c.req.param('id'));
    if (!project) return c.json({ error: 'no-such-project' }, 404);
    const share = await openShare(db, project.id);
    return c.json({ share: share && about(share) });
  });

  /** Opens a link to the circuit, or shows the circuit as it is now at the link it has. */
  app.post(
    '/projects/:id/share',
    bodyLimit({
      maxSize: MAX_DOCUMENT_BYTES + 4096,
      onError: (c) => c.json({ error: 'too-large' }, 413),
    }),
    async (c) => {
      const input = await body(
        c,
        Type.Object(
          { document: ProjectDocument, copy: Type.Boolean(), name: Type.Boolean() },
          { additionalProperties: false },
        ),
      );
      const who = await requireUser(c);
      const { db } = c.var;
      const project = await own(db, who.userId, c.req.param('id'));
      if (!project) return c.json({ error: 'no-such-project' }, 404);
      const [maker] = await db
        .select({ kind: users.kind })
        .from(users)
        .where(eq(users.id, who.userId));
      // What was measured is the student's own record, and is not part of the circuit.
      const document = { ...input.document };
      delete document.observations;
      const shown = {
        document,
        allowCopy: input.copy,
        showName: input.name && maker?.kind === 'adult',
        updatedAt: new Date(),
      };
      // Twice at once: the second finds the first one's link, and brings it up to date.
      for (let tries = 0; tries < 3; tries++) {
        const open = await openShare(db, project.id);
        if (open) {
          await db.update(shares).set(shown).where(eq(shares.id, open.id));
          return c.json({ share: about({ ...open, ...shown }) });
        }
        try {
          const [made] = await db
            .insert(shares)
            .values({ ...shown, code: normaliseCode(makeCode(2)), projectId: project.id })
            .returning();
          return c.json({ share: about(made!) }, 201);
        } catch (error) {
          if (!isUniqueViolation(error)) throw error;
        }
      }
      return c.json({ error: 'save-conflict' }, 409);
    },
  );

  /** Closes the link for good: sharing again makes a new one. What it showed is emptied. */
  app.post('/projects/:id/share/close', async (c) => {
    const who = await requireUser(c);
    const { db } = c.var;
    const project = await own(db, who.userId, c.req.param('id'));
    if (!project) return c.json({ error: 'no-such-project' }, 404);
    await db
      .update(shares)
      .set({ closedAt: new Date(), document: {} })
      .where(and(eq(shares.projectId, project.id), isNull(shares.closedAt)));
    return c.json({ ok: true });
  });

  /** What a link shows, to anyone who has it. */
  app.get('/shared/:code', async (c) => {
    // Closing a link works at once: no copy of the answer is kept on the way.
    c.header('cache-control', 'no-store');
    c.header('x-robots-tag', 'noindex');
    const code = normaliseCode(c.req.param('code'));
    if (!CODE.test(code)) return c.json({ error: 'no-such-link' }, 404);
    const [row] = await c.var.db
      .select({
        // As text: put into the answer as it is, not read and written again (10 ms of CPU).
        document: sql<string>`${shares.document}`,
        allowCopy: shares.allowCopy,
        by: sql<string | null>`CASE WHEN ${shares.showName} THEN ${users.displayName} END`,
        closed: sql<number>`${shares.closedAt} IS NOT NULL OR ${projects.deletedAt} IS NOT NULL
          OR ${users.deactivatedAt} IS NOT NULL OR ${users.suspendedAt} IS NOT NULL`,
      })
      .from(shares)
      .innerJoin(projects, eq(projects.id, shares.projectId))
      .innerJoin(users, eq(users.id, projects.ownerId))
      .where(eq(shares.code, code))
      .limit(1);
    if (!row) return c.json({ error: 'no-such-link' }, 404);
    if (row.closed) return c.json({ error: 'link-closed' }, 404);
    const rest = JSON.stringify({ copy: Boolean(row.allowCopy), by: row.by });
    return c.body(`${rest.slice(0, -1)},"document":${row.document}}`, 200, {
      'content-type': 'application/json',
    });
  });

  return app;
}
