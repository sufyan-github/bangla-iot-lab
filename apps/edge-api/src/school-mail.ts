import { and, eq, isNotNull, isNull } from 'drizzle-orm';
import type { Context } from 'hono';
import type { AppEnv } from './context';
import { schoolMemberships, schools, users } from './db/schema';
import { accountEmails } from './emails';
import type { MailMessage } from './mail';

/**
 * The emails about a school's approval (D-173). What they tell of has already
 * happened, so one that cannot be sent is logged and stops nothing: the school
 * is in the lab office, and its state is on the teacher's page.
 */
async function sendAll(c: Context<AppEnv>, messages: MailMessage[]): Promise<void> {
  for (const message of messages) {
    try {
      await c.var.mailer.send(message);
    } catch (error) {
      console.error('school email not sent', error);
    }
  }
}

/** Tells the lab's owners of the schools this teacher asked for that still wait. */
export async function tellOwnersOfSchool(c: Context<AppEnv>, teacherId: string): Promise<void> {
  const { db, config } = c.var;
  const waiting = await db
    .select({
      name: schools.name,
      district: schools.district,
      teacher: users.displayName,
      email: users.email,
    })
    .from(schoolMemberships)
    .innerJoin(schools, eq(schools.id, schoolMemberships.schoolId))
    .innerJoin(users, eq(users.id, schoolMemberships.userId))
    .where(
      and(
        eq(schoolMemberships.userId, teacherId),
        eq(schoolMemberships.role, 'school_admin'),
        isNull(schoolMemberships.endedAt),
        eq(schools.status, 'pending'),
        isNull(schools.archivedAt),
      ),
    );
  if (waiting.length === 0) return;
  const owners = await db
    .select({ email: users.email })
    .from(users)
    .where(
      and(
        eq(users.platformRole, 'platform_admin'),
        isNotNull(users.emailVerifiedAt),
        isNull(users.suspendedAt),
        isNull(users.deactivatedAt),
      ),
    );
  const mail = accountEmails(config.webOrigin);
  await sendAll(
    c,
    waiting.flatMap((school) =>
      owners.flatMap((owner) =>
        owner.email
          ? [
              mail.schoolAsked(
                owner.email,
                school,
                { name: school.teacher, email: school.email },
                config.officeOrigin,
              ),
            ]
          : [],
      ),
    ),
  );
}

/** Tells a school's admin that it has been approved. */
export async function tellSchoolApproved(c: Context<AppEnv>, schoolId: string): Promise<void> {
  const { db, config } = c.var;
  const admins = await db
    .select({ name: users.displayName, email: users.email, school: schools.name })
    .from(schoolMemberships)
    .innerJoin(schools, eq(schools.id, schoolMemberships.schoolId))
    .innerJoin(users, eq(users.id, schoolMemberships.userId))
    .where(
      and(
        eq(schoolMemberships.schoolId, schoolId),
        eq(schoolMemberships.role, 'school_admin'),
        isNull(schoolMemberships.endedAt),
        isNull(users.deactivatedAt),
        // An address nobody has confirmed may be someone else's.
        isNotNull(users.emailVerifiedAt),
      ),
    );
  const mail = accountEmails(config.webOrigin);
  await sendAll(
    c,
    admins.flatMap((admin) =>
      admin.email ? [mail.schoolApproved(admin.email, admin.name, admin.school)] : [],
    ),
  );
}
