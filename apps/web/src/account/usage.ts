import { LAB_ONLY } from '../api';
import { call, useAccount } from './client';

/**
 * What a signed-in student does, for the owner's usage view (D-146): pages and
 * lessons opened, circuits made, the simulation run, and minutes spent with
 * the lab in view. Kept on the device and sent in small groups, also after
 * being offline; each event has its own id, so one sent twice counts once, and
 * names whose it is, so on a shared device one person's use is never sent as
 * the next one's (D-153). What cannot be sent waits for them to sign in again.
 * Details are paths and lesson ids only, never anything typed.
 */
export type UsageKind = 'page-open' | 'lesson-open' | 'circuit-made' | 'program-run' | 'time-spent';

interface UsageEvent {
  id: string;
  /** The account that did it. Older entries without one are dropped: nobody can say whose they are. */
  userId?: string;
  kind: UsageKind;
  detail?: string;
  seconds?: number;
  at: string;
}

const KEY = 'banglalab.usage';
/** At most this many wait on the device; the oldest go first. */
const MAX_WAITING = 300;
const SEND_EVERY_MS = 60_000;
/** Time in view is reported every five minutes of use. */
const TIME_REPORT_S = 300;

function waiting(): UsageEvent[] {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? '[]') as UsageEvent[];
  } catch {
    return [];
  }
}

function keep(events: UsageEvent[]): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(events.slice(-MAX_WAITING)));
  } catch {
    // Private mode or a full device: usage is not essential.
  }
}

/** A path with ids taken out, so it names a kind of page, not a student's circuit. */
export function pageName(path: string): string {
  return path
    .split(/[?#]/)[0]!
    .replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, ':id')
    .replace(/[^A-Za-z0-9/._:-]/g, '')
    .slice(0, 120);
}

const signedInAs = () => useAccount.getState().me?.user.id;

/** Notes that something happened, while someone is signed in. */
export function track(kind: UsageKind, detail?: string): void {
  const userId = signedInAs();
  if (!LAB_ONLY && userId) note(userId, kind, detail);
}

function note(userId: string, kind: UsageKind, detail?: string, seconds?: number): void {
  const event: UsageEvent = {
    id: crypto.randomUUID(),
    userId,
    kind,
    at: new Date().toISOString(),
    ...(detail ? { detail: pageName(detail) } : {}),
    ...(seconds !== undefined ? { seconds } : {}),
  };
  keep([...waiting(), event]);
}

let sending = false;

/** Sends what is waiting for the account signed in, fifty at a time; what fails stays for the next try. */
export async function sendUsage(): Promise<void> {
  const userId = signedInAs();
  if (LAB_ONLY || sending || !userId) return;
  sending = true;
  try {
    keep(waiting().filter((e) => e.userId));
    // Only while the same person is signed in: the server counts it for whoever is.
    while (signedInAs() === userId) {
      const batch = waiting()
        .filter((e) => e.userId === userId)
        .slice(0, 50);
      if (batch.length === 0) return;
      const answer = await call('/v1/usage', {
        events: batch.map(({ userId: _owner, ...event }) => event),
      });
      // Signed out or offline: keep them. A refused batch is dropped, or it would block the rest.
      if (!answer.ok && (answer.error === 'offline' || answer.error === 'signed-out')) return;
      const sent = new Set(batch.map((e) => e.id));
      keep(waiting().filter((e) => !sent.has(e.id)));
    }
  } finally {
    sending = false;
  }
}

/** Notes the time counted so far, while someone's time is being counted. */
let reportTime = () => {};

/** Before signing out, while the session still works: this person's use so far goes to their account. */
export async function settleUsage(): Promise<void> {
  reportTime();
  await sendUsage();
}

/**
 * Counts this account's time with the lab in view, and sends usage every
 * minute and when the page is hidden. Stopping notes the rest as theirs.
 */
export function startUsage(userId: string): () => void {
  if (LAB_ONLY) return () => {};
  let seconds = 0;
  let last = Date.now();
  const tick = () => {
    const now = Date.now();
    // Only while the page is in view, and never more than the gap a timer can have.
    if (document.visibilityState === 'visible') seconds += Math.min((now - last) / 1000, 90);
    last = now;
  };
  const report = () => {
    tick();
    if (seconds >= 1) note(userId, 'time-spent', undefined, Math.round(seconds));
    seconds = 0;
  };
  const timer = setInterval(() => {
    tick();
    if (seconds >= TIME_REPORT_S) report();
    void sendUsage();
  }, SEND_EVERY_MS);
  const onVisibility = () => {
    if (document.visibilityState === 'hidden') {
      report();
      void sendUsage();
    } else {
      last = Date.now();
    }
  };
  document.addEventListener('visibilitychange', onVisibility);
  reportTime = report;
  return () => {
    report();
    reportTime = () => {};
    clearInterval(timer);
    document.removeEventListener('visibilitychange', onVisibility);
  };
}
