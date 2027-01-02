import { LESSONS, REPAIRS } from '@banglalab/lessons';
import type { useT } from '../i18n';

/**
 * What a teacher can set for a class (D-172): a lesson, or a circuit to mend.
 * A circuit goes by its number, `repair-3`, as its own id gives the fault away.
 */
const REPAIR = /^repair-(\d+)$/;
export const repairWork = (n: number) => `repair-${n}`;

export interface Classwork {
  title: string;
  /** How many steps it has; mending a circuit is one. */
  steps: number;
  /** The address that opens it, where it was left or from the beginning. */
  to: string;
}

/** The lesson or circuit an id names; one this build does not know has its id for a title. */
export function classwork(id: string, { t, locale, number }: ReturnType<typeof useT>): Classwork {
  const n = Number(REPAIR.exec(id)?.[1] ?? 0);
  if (REPAIRS[n - 1]) {
    return { title: t('repair.name', { n: number(n) }), steps: 1, to: `/fix/${n}` };
  }
  const lesson = LESSONS.find((l) => l.id === id);
  return {
    title: lesson?.title[locale] ?? id,
    steps: lesson?.steps.length ?? 0,
    to: lesson ? `/start/lesson/${id}` : '/lessons',
  };
}

/** One learner on the teacher's board. */
export interface AtWork {
  enrolment: string;
  pseudonym: string;
  /** How many different steps they have finished. */
  steps: number;
  done: boolean;
  /** When they last finished one. */
  lastAt: string | null;
}

/** On one step this long, they may want help; much longer, they have gone home. */
const LONG_MS = 4 * 60_000;
const GONE_MS = 60 * 60_000;

/**
 * The step several learners have been on for some minutes, the most crowded
 * one, or null. Those who have only just got there are not stuck, nor those
 * who have not begun.
 */
export function stuckAt(
  learners: readonly AtWork[],
  now: number,
): { step: number; count: number } | null {
  const crowd = new Map<number, number>();
  for (const { steps, done, lastAt } of learners) {
    if (done || steps === 0 || !lastAt) continue;
    const since = now - Date.parse(lastAt);
    if (since < LONG_MS || since > GONE_MS) continue;
    crowd.set(steps + 1, (crowd.get(steps + 1) ?? 0) + 1);
  }
  // Two in a small class are several; in a class of fifty, five.
  const several = Math.max(2, Math.ceil(learners.length / 10));
  const [most] = [...crowd].sort((a, b) => b[1] - a[1] || a[0] - b[0]);
  return most && most[1] >= several ? { step: most[0], count: most[1] } : null;
}
