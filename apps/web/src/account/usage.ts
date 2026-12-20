import { LAB_ONLY } from '../api';
import { call, useAccount } from './client';

/**
 * What a signed-in student does, for the owner's usage view (D-146): pages and
 * lessons opened, circuits made, the simulation run, and minutes spent with
 * the lab in view. Kept on the device and sent in small groups, also after
 * being offline; each event has its own id, so one sent twice counts once.
 * Details are paths and lesson ids only, never anything typed.
 */
export type UsageKind = 'page-open' | 'lesson-open' | 'circuit-made' | 'program-run' | 'time-spent';

interface UsageEvent {
  id: string;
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

/** Notes that something happened, while someone is signed in. */
export function track(kind: UsageKind, detail?: string, seconds?: number): void {
  if (LAB_ONLY || !useAccount.getState().me) return;
  const event: UsageEvent = {
    id: crypto.randomUUID(),
    kind,
    at: new Date().toISOString(),
    ...(detail ? { detail: pageName(detail) } : {}),
    ...(seconds !== undefined ? { seconds } : {}),
  };
  keep([...waiting(), event]);
}

let sending = false;

/** Sends what is waiting, fifty at a time; what fails stays for the next try. */
export async function sendUsage(): Promise<void> {
  if (LAB_ONLY || sending || !useAccount.getState().me) return;
  sending = true;
  try {
    for (;;) {
      const batch = waiting().slice(0, 50);
      if (batch.length === 0) return;
      const answer = await call('/v1/usage', { events: batch });
      // Signed out or offline: keep them. A refused batch is dropped, or it would block the rest.
      if (!answer.ok && (answer.error === 'offline' || answer.error === 'signed-out')) return;
      const sent = new Set(batch.map((e) => e.id));
      keep(waiting().filter((e) => !sent.has(e.id)));
    }
  } finally {
    sending = false;
  }
}

/** Counts time with the lab in view, and sends usage every minute and when the page is hidden. */
export function startUsage(): () => void {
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
    if (seconds >= 1) track('time-spent', undefined, Math.round(seconds));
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
  return () => {
    clearInterval(timer);
    document.removeEventListener('visibilitychange', onVisibility);
  };
}
