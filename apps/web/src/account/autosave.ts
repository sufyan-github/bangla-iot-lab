import { LAB_ONLY } from '../api';
import { projectStore } from '../storage/projects';
import { useAccount } from './client';
import { documentOf, saveToCloud } from './cloud';

/**
 * Circuits saved to the account by themselves (D-146), so a student's work
 * and history are in their account without pressing anything: a paid account
 * keeps it all, a free one its five newest circuits (D-171).
 *
 * The lab already saves to the device about a second after each change; then
 * this waits for the circuit to be left alone for a while, and saves at most
 * once a minute for each circuit, as each save is a new version kept on the
 * server. Unchanged circuits are not sent again. Offline, it tries again
 * later. If the account's copy is gone (a free account's, beyond those five, after 7 days), the
 * circuit is saved as a new one.
 */
const QUIET_MS = 10_000;
const MIN_GAP_MS = 60_000;

const lastSent = new Map<string, { at: number; text: string }>();
const timers = new Map<string, ReturnType<typeof setTimeout>>();
const busy = new Set<string>();

/** Whose circuits go to the account: anyone signed in, in a build with a server. */
const enabled = () => !LAB_ONLY && Boolean(useAccount.getState().me);

/** Asks for the circuit to be saved to the account once it has been left alone. */
export function saveToAccountSoon(projectId: string, delay = QUIET_MS): void {
  if (!enabled()) return;
  clearTimeout(timers.get(projectId));
  const last = lastSent.get(projectId);
  const wait = Math.max(delay, last ? last.at + MIN_GAP_MS - Date.now() : 0);
  timers.set(
    projectId,
    setTimeout(() => void saveToAccountNow(projectId), wait),
  );
}

/** Saves the circuit to the account now, if it changed since the last time. */
export async function saveToAccountNow(projectId: string): Promise<void> {
  clearTimeout(timers.get(projectId));
  timers.delete(projectId);
  if (!enabled() || busy.has(projectId)) return;
  busy.add(projectId);
  try {
    const project = await projectStore.get(projectId);
    if (!project) return;
    const text = JSON.stringify(documentOf(project));
    if (lastSent.get(projectId)?.text === text) return;
    let answer = await saveToCloud(project);
    // The account's copy was removed: keep this circuit there as a new one.
    if (!answer.ok && answer.error === 'no-such-project') {
      answer = await saveToCloud({ ...project, cloudId: undefined });
    }
    if (answer.ok) {
      lastSent.set(projectId, { at: Date.now(), text });
    } else if (answer.error === 'offline' || answer.error === 'too-many-tries') {
      saveToAccountSoon(projectId, MIN_GAP_MS);
    }
  } finally {
    busy.delete(projectId);
  }
}

/** Tries everything still waiting, as when the connection comes back or its owner signs out. */
export async function saveWaiting(): Promise<void> {
  await Promise.all([...timers.keys()].map(saveToAccountNow));
}

if (typeof window !== 'undefined') {
  window.addEventListener('online', () => void saveWaiting());
  // Leaving the lab: send what is waiting rather than wait out the quiet time.
  window.addEventListener('pagehide', () => void saveWaiting());
}
