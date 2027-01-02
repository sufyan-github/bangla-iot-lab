import { approvedGuardian } from './auth/access';
import type { Db } from './db/client';
import { accountEmails } from './emails';
import type { Mailer } from './mail';

/**
 * Tells an account's own address that its password was changed (D-174), or
 * the guardian of a learner's: whoever did not do it can act on it at once.
 */
export async function tellPasswordChanged(
  db: Db,
  mailer: Mailer,
  webOrigin: string,
  user: { id: string; email: string | null; displayName: string },
): Promise<void> {
  const guardian = user.email ? null : await approvedGuardian(db, user.id);
  const to = user.email ?? guardian?.email;
  if (!to) return;
  await mailer.send(
    accountEmails(webOrigin).passwordChanged(to, user.displayName, guardian !== null),
  );
}
