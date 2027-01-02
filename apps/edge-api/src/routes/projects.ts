import { and, desc, eq, isNull, max } from 'drizzle-orm';
import { Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { Type } from 'typebox';
import { requireUser } from '../auth/access';
import type { AppEnv } from '../context';
import type { Db } from '../db/client';
import { isUniqueViolation } from '../db/errors';
import { uuidv7 } from '../db/ids';
import { projects, projectVersions } from '../db/schema';
import { body } from '../validate';

/**
 * Circuits kept in the account, so work follows a person between devices:
 * the routes of apps/api/src/routes/projects.ts on Workers and D1. Each save
 * adds a version; nothing is rewritten, and removing only hides it.
 *
 * D-146, D-171: a free account always keeps its five newest circuits and a
 * paid one all of them (src/retention.ts). Reading a document is CPU time, and the
 * free plan gives 10 ms a request, so the largest is half of apps/api's.
 */
export const MAX_DOCUMENT_BYTES = 512 * 1024;
/** How many circuits one person may keep. */
export const MAX_PROJECTS = 200;

/** A circuit as the lab saves it, checked only for shape; the lab checks it fully when it opens it. */
export const ProjectDocument = Type.Object({
  name: Type.String({ maxLength: 80 }),
  circuit: Type.Object(
    { schemaVersion: Type.Integer({ minimum: 1 }) },
    { additionalProperties: true },
  ),
  programs: Type.Optional(Type.Record(Type.String(), Type.Unknown())),
  sheet: Type.Optional(Type.Unknown()),
  observations: Type.Optional(Type.Unknown()),
});
const Uuid = '^[0-9a-fA-F-]{36}$';

/** The person's own circuit that is not removed, or null. */
export async function own(db: Db, userId: string, id: string) {
  const [row] = await db
    .select()
    .from(projects)
    .where(and(eq(projects.id, id), eq(projects.ownerId, userId), isNull(projects.deletedAt)))
    .limit(1);
  return row ?? null;
}

export function projectRoutes() {
  const app = new Hono<AppEnv>();

  /** Saves a circuit: a new one, or (with `id`) a new version of one already kept. */
  app.post(
    '/projects',
    bodyLimit({
      maxSize: MAX_DOCUMENT_BYTES + 4096,
      onError: (c) => c.json({ error: 'too-large' }, 413),
    }),
    async (c) => {
      const input = await body(
        c,
        Type.Object(
          { id: Type.Optional(Type.String({ pattern: Uuid })), document: ProjectDocument },
          { additionalProperties: false },
        ),
      );
      const who = await requireUser(c);
      const { db } = c.var;
      const { document } = input;
      const title = document.name.trim() || '—';
      const now = new Date();

      if (!input.id) {
        const kept = await db
          .select({ id: projects.id })
          .from(projects)
          .where(and(eq(projects.ownerId, who.userId), isNull(projects.deletedAt)));
        if (kept.length >= MAX_PROJECTS) return c.json({ error: 'too-many-projects' }, 409);
        const id = uuidv7();
        await db.batch([
          db.insert(projects).values({ id, ownerId: who.userId, title, updatedAt: now }),
          db.insert(projectVersions).values({
            projectId: id,
            version: 1,
            schemaVersion: document.circuit.schemaVersion,
            document,
          }),
        ]);
        return c.json({ id, version: 1 }, 201);
      }

      const project = await own(db, who.userId, input.id);
      if (!project) return c.json({ error: 'no-such-project' }, 404);
      const [row] = await db
        .select({ latest: max(projectVersions.version) })
        .from(projectVersions)
        .where(eq(projectVersions.projectId, project.id));
      const version = (row?.latest ?? 0) + 1;
      try {
        // Two saves of one circuit at once: the version's unique index lets one through.
        await db.batch([
          db.insert(projectVersions).values({
            projectId: project.id,
            version,
            schemaVersion: document.circuit.schemaVersion,
            document,
          }),
          db.update(projects).set({ title, updatedAt: now }).where(eq(projects.id, project.id)),
        ]);
      } catch (error) {
        if (isUniqueViolation(error)) return c.json({ error: 'save-conflict' }, 409);
        throw error;
      }
      return c.json({ id: project.id, version }, 201);
    },
  );

  /** The person's circuits in the account, newest first. */
  app.get('/projects', async (c) => {
    const who = await requireUser(c);
    const rows = await c.var.db
      .select({
        id: projects.id,
        title: projects.title,
        updatedAt: projects.updatedAt,
        version: max(projectVersions.version),
      })
      .from(projects)
      .leftJoin(projectVersions, eq(projectVersions.projectId, projects.id))
      .where(and(eq(projects.ownerId, who.userId), isNull(projects.deletedAt)))
      .groupBy(projects.id)
      .orderBy(desc(projects.updatedAt));
    return c.json({ projects: rows });
  });

  /** A circuit's newest version. */
  app.get('/projects/:id', async (c) => {
    const who = await requireUser(c);
    const { db } = c.var;
    const project = await own(db, who.userId, c.req.param('id'));
    if (!project) return c.json({ error: 'no-such-project' }, 404);
    const [latest] = await db
      .select({ version: projectVersions.version, document: projectVersions.document })
      .from(projectVersions)
      .where(eq(projectVersions.projectId, project.id))
      .orderBy(desc(projectVersions.version))
      .limit(1);
    return c.json({ id: project.id, title: project.title, ...latest });
  });

  /** Takes a circuit out of the list; the retention job removes it later. */
  app.post('/projects/:id/remove', async (c) => {
    const who = await requireUser(c);
    const { db } = c.var;
    const project = await own(db, who.userId, c.req.param('id'));
    if (!project) return c.json({ error: 'no-such-project' }, 404);
    await db.update(projects).set({ deletedAt: new Date() }).where(eq(projects.id, project.id));
    return c.json({ ok: true });
  });

  return app;
}
