import { describe, expect, it } from 'vitest';
import { stuckAt, type AtWork } from './classwork';

const NOW = Date.parse('2027-01-03T10:00:00Z');
const at = (steps: number, minutesAgo: number, done = false): AtWork => ({
  enrolment: `${steps}-${minutesAgo}`,
  pseudonym: 'x',
  steps,
  done,
  lastAt: steps ? new Date(NOW - minutesAgo * 60_000).toISOString() : null,
});

describe('who is stuck (D-172)', () => {
  it('names the step several have been on for some minutes', () => {
    expect(stuckAt([at(2, 6), at(2, 9), at(4, 8), at(5, 1, true)], NOW)).toEqual({
      step: 3,
      count: 2,
    });
  });

  it('says nothing of one learner, of those just arrived, finished, gone home or not begun', () => {
    expect(stuckAt([at(2, 6), at(3, 6)], NOW)).toBeNull();
    expect(stuckAt([at(2, 1), at(2, 2)], NOW)).toBeNull();
    expect(stuckAt([at(5, 9, true), at(5, 9, true)], NOW)).toBeNull();
    expect(stuckAt([at(2, 600), at(2, 700)], NOW)).toBeNull();
    expect(stuckAt([at(0, 9), at(0, 9)], NOW)).toBeNull();
  });

  it('asks for more of them in a big class', () => {
    const big = Array.from({ length: 46 }, () => at(5, 9, true));
    expect(stuckAt([...big, at(2, 6), at(2, 6)], NOW)).toBeNull();
    expect(stuckAt([...big, ...Array.from({ length: 6 }, () => at(2, 6))], NOW)?.count).toBe(6);
  });
});
