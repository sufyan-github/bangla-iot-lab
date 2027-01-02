import type { Context } from 'hono';
import type { AppEnv } from './context';

/**
 * Work the answer does not wait for, such as sending an email: the answer is
 * as quick whether or not there was anyone to write to, so its time tells
 * nothing (D-174). What goes wrong is logged. Where there is no Worker to
 * finish it, as in tests, it is waited for.
 */
export async function later(c: Context<AppEnv>, work: () => Promise<void>): Promise<void> {
  const done = work().catch((error) => console.error('work after the answer failed', error));
  try {
    c.executionCtx.waitUntil(done);
  } catch {
    await done;
  }
}
